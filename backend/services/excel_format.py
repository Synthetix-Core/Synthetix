"""Shared helpers for Synthetix Platform Excel export/import (format v2)."""

import io
import json
import os
import re
import struct
import uuid
import zipfile
from datetime import datetime, timezone
from xml.etree import ElementTree as ET

EXPORT_FORMAT_VERSION = "2.3"
README_SHEET = "_README"
META_SHEET = "_META"
LEGACY_META_COL = 0
LEGACY_REF_COL = 1
LEGACY_DATA_START_COL = 2
DATA_START_COL = 0
VALUE_COL = 3
LEGACY_FIELD_COL = 3
LEGACY_VALUE_COL_WITH_FIELD = 4
LEGACY_TYPE_COL = 4
LEGACY_VALUE_COL_WITH_TYPE = 5
LEGACY_VALUE_COL = LEGACY_VALUE_COL_WITH_TYPE

NODE_TYPES = {
    "subproject": "Test module",
    "feature": "Feature",
    "step": "Test step",
    "action": "UI action",
    "input": "Test input",
    "coords": "UI target",
    "check": "Assertion",
    "output": "Module exit",
    "data": "Data",
    "other": "Other",
}

NODE_TYPE_ALIASES = {
    "test": "feature",
    "fixture": "data",
    "api": "feature",
    "db": "data",
    "flow": "step",
}

DEPENDENCY_TYPES = {
    "required": "Blocking",
    "optional": "Optional",
    "suggests": "Suggested",
    "parallel": "Parallel",
    "conditional": "Conditional",
    "fallback": "Fallback",
    "exclusive": "Exclusive",
}

DEPENDENCY_LABEL_TO_KEY = {label: key for key, label in DEPENDENCY_TYPES.items()}

DEPENDENCY_HINTS = {
    "required": "Step B starts only after step A succeeds",
    "optional": "Step B may run without step A",
    "suggests": "Step A recommends step B next",
    "parallel": "Steps may run in parallel",
    "conditional": "Step B depends on a condition from step A",
    "fallback": "Step B is an alternate path after step A",
    "exclusive": "Only one branch may run",
}

RUN_STATUS_LABELS = {
    "not_run": "Not run",
    "pass": "Pass",
    "fail": "Fail",
    "blocked": "Blocked",
}

STEP_TYPE_COLORS = {
    "action": "#dbeafe",
    "check": "#dcfce7",
    "input": "#fef3c7",
    "output": "#ede9fe",
    "feature": "#f1f5f9",
    "step": "#e0f2fe",
    "coords": "#cffafe",
    "data": "#fce7f3",
    "other": "#f8fafc",
}

STATUS_COLORS = {
    "not_run": ("#f8fafc", "#64748b"),
    "pass": ("#dcfce7", "#166534"),
    "fail": ("#fee2e2", "#b91c1c"),
    "blocked": ("#ffedd5", "#c2410c"),
}

FIELD_TYPES = {
    "text": "Text",
    "paragraph": "Long text",
    "number": "Number",
    "email": "Email",
    "password": "Password",
    "phone": "Phone",
    "date": "Date",
    "datetime": "Date & time",
    "yesno": "Yes / No",
    "selector": "Element selector",
    "coordinates": "Coordinates (X, Y)",
    "action": "UI action",
    "url": "URL / path",
    "file": "File path",
    "image": "Image",
    "json": "JSON",
    "api_method": "HTTP method",
    "status": "HTTP status",
    "header": "HTTP header",
    "cookie": "Cookie",
    "env": "Environment var",
    "variable": "Test variable",
    "duration": "Duration (ms)",
    "regex": "Regex pattern",
    "list": "List (comma-separated)",
    "table": "Table",
}

FIELD_LABEL_TO_KEY = {label: key for key, label in FIELD_TYPES.items()}

NODE_LABEL_TO_KEY = {label: key for key, label in NODE_TYPES.items()}

INVALID_SHEET_CHARS = re.compile(r"[\[\]:*?/\\]")


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


def resolve_node_type(node_type: str) -> str:
    return NODE_TYPE_ALIASES.get(node_type, node_type or "feature")


def node_type_label(node_type: str) -> str:
    resolved = resolve_node_type(node_type)
    return NODE_TYPES.get(resolved, resolved.replace("_", " ").title())


def node_type_key(label: str) -> str:
    return NODE_LABEL_TO_KEY.get(label, label.strip().lower().replace(" ", "_"))


def dependency_label(dep: str) -> str:
    return DEPENDENCY_TYPES.get(dep, dep.replace("_", " ").title())


def dependency_hint(dep: str) -> str:
    return DEPENDENCY_HINTS.get(dep, "")


def run_status_label(status: str | None) -> str:
    return RUN_STATUS_LABELS.get(status or "not_run", RUN_STATUS_LABELS["not_run"])


def step_type_bg(node_type: str) -> str:
    resolved = resolve_node_type(node_type)
    return STEP_TYPE_COLORS.get(resolved, STEP_TYPE_COLORS["other"])


def dependency_key(label: str) -> str:
    return DEPENDENCY_LABEL_TO_KEY.get(label, label.strip().lower().replace(" ", "_"))


def field_type_label(field_type: str) -> str:
    return FIELD_TYPES.get(field_type, field_type.replace("_", " ").title())


def field_type_key(label: str) -> str:
    return FIELD_LABEL_TO_KEY.get(label, label.strip().lower().replace(" ", "_"))


def is_known_field_type_label(label: str) -> bool:
    return label in FIELD_LABEL_TO_KEY


def resolve_import_field_layout(ref: dict, field_cells: list[str]) -> tuple[str, int]:
    if ref.get("field_type"):
        field_type = field_type_key(str(ref["field_type"]))
        if ref.get("layout") == "v23" or ref.get("table_part") in {"label", "header", "row"}:
            return field_type, VALUE_COL
        if ref.get("layout") != "v23" and _looks_like_v22_field_column(ref, field_cells):
            return field_type, LEGACY_VALUE_COL_WITH_FIELD
        return field_type, VALUE_COL

    if len(field_cells) > LEGACY_TYPE_COL and is_known_field_type_label(field_cells[LEGACY_TYPE_COL]):
        return field_type_key(field_cells[LEGACY_TYPE_COL]), LEGACY_VALUE_COL_WITH_TYPE

    return "text", VALUE_COL


def _looks_like_v22_field_column(ref: dict, field_cells: list[str]) -> bool:
    if ref.get("layout") == "v23":
        return False
    if ref.get("table_part") == "label":
        return False
    if len(field_cells) <= LEGACY_VALUE_COL_WITH_FIELD:
        return False
    field_name = str(field_cells[LEGACY_FIELD_COL] or "").strip()
    if not field_name:
        return False
    if ref.get("table_part") in {"header", "row"}:
        return True
    value_at_legacy = str(field_cells[LEGACY_VALUE_COL_WITH_FIELD] or "").strip()
    return bool(value_at_legacy) or field_name != str(field_cells[2] or "").strip()


def split_import_row_values(field_cells: list[str], value_start: int, width: int | None = None) -> list[str]:
    values = [str(field_cells[index] or "") for index in range(value_start, len(field_cells))]
    while values and not values[-1]:
        values.pop()
    if width is None:
        return values
    padded = values[:width]
    while len(padded) < width:
        padded.append("")
    return padded


def parse_table_field_value(raw) -> dict:
    if isinstance(raw, dict) and isinstance(raw.get("columns"), list):
        return parse_table_value(raw)
    if isinstance(raw, str):
        try:
            return parse_table_value(json.loads(raw))
        except (json.JSONDecodeError, TypeError):
            pass
    return {"columns": [], "rows": []}


def parse_table_value(raw) -> dict:
    if not raw:
        return {"columns": [], "rows": []}
    if isinstance(raw, dict) and isinstance(raw.get("columns"), list):
        columns = [str(col or f"Column {index + 1}") for index, col in enumerate(raw["columns"])]
        width = max(len(columns), 1)
        rows = []
        for row in raw.get("rows") or []:
            cells = [str(cell or "") for cell in row] if isinstance(row, list) else []
            while len(cells) < width:
                cells.append("")
            rows.append(cells[:width])
        return {"columns": columns, "rows": rows}
    return {"columns": [], "rows": []}


def format_field_value(field: dict) -> str:
    value = field.get("value", "")
    field_type = field.get("type", "text")

    if field_type == "yesno":
        yes = str(value).lower() in {"yes", "true", "oui", "1"}
        return "Yes" if yes else "No"

    if field_type == "coordinates":
        parts = [part.strip() for part in str(value).split(",")]
        x = parts[0] if parts else "0"
        y = parts[1] if len(parts) > 1 else "0"
        return f"X: {x}, Y: {y}"

    if field_type == "table":
        try:
            data = json.loads(value) if isinstance(value, str) else value
            if isinstance(data, dict) and isinstance(data.get("columns"), list):
                lines = ["\t".join(str(col) for col in data["columns"])]
                for row in data.get("rows", []):
                    cells = row if isinstance(row, list) else []
                    lines.append("\t".join(str(cell) for cell in cells))
                return "\n".join(lines)
        except (json.JSONDecodeError, TypeError):
            pass

    if value is None or value == "":
        return ""

    return str(value)


def parse_field_value(raw: str, field_type: str) -> str:
    text = (raw or "").strip()
    if field_type == "yesno":
        return "yes" if text.lower() in {"yes", "true", "oui", "1"} else "no"
    if field_type == "coordinates":
        cleaned = text.replace("X:", "").replace("Y:", "").replace("·", ",")
        parts = [part.strip() for part in cleaned.split(",") if part.strip()]
        if len(parts) >= 2:
            return f"{parts[0]},{parts[1]}"
        return text
    if field_type == "table":
        if not text:
            return json.dumps({"columns": ["Column 1", "Column 2"], "rows": [["", ""]]}, ensure_ascii=False)
        try:
            parsed = json.loads(text)
            if isinstance(parsed, dict) and isinstance(parsed.get("columns"), list):
                return json.dumps(parsed, ensure_ascii=False)
        except json.JSONDecodeError:
            pass
        lines = [line for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n") if line.strip()]
        if not lines:
            return json.dumps({"columns": ["Column 1", "Column 2"], "rows": [["", ""]]}, ensure_ascii=False)
        matrix = [line.split("\t") for line in lines]
        width = max(len(row) for row in matrix)
        normalized = []
        for row in matrix:
            cells = [str(cell) for cell in row]
            while len(cells) < width:
                cells.append("")
            normalized.append(cells[:width])
        columns = [cell.strip() or f"Column {index + 1}" for index, cell in enumerate(normalized[0])]
        data_rows = normalized[1:] if len(normalized) > 1 else [[""] * width]
        return json.dumps({"columns": columns, "rows": data_rows}, ensure_ascii=False)
    return text


def normalize_sections(node: dict) -> list[dict]:
    sections = node.get("sections") or []
    if sections:
        return [
            {
                "id": section.get("id") or new_id(),
                "title": section.get("title") or "General",
                "fields": [
                    {
                        "id": field.get("id") or new_id(),
                        "label": field.get("label") or "",
                        "value": field.get("value", ""),
                        "type": field.get("type") or "text",
                    }
                    for field in (section.get("fields") or [])
                ],
            }
            for section in sections
        ]

    legacy = node.get("testData")
    if isinstance(legacy, dict) and legacy:
        return [{
            "id": new_id(),
            "title": "General",
            "fields": [
                {
                    "id": new_id(),
                    "label": key,
                    "value": value,
                    "type": "text",
                }
                for key, value in legacy.items()
            ],
        }]

    return []


def normalize_project(raw: dict) -> dict:
    meta = raw.get("meta") or {}

    if raw.get("overview") is not None and raw.get("subProjects") is not None:
        overview_raw = raw.get("overview") or {}
        overview = {
            "nodes": overview_raw.get("nodes") or [],
            "edges": overview_raw.get("edges") or [],
            "groups": overview_raw.get("groups") or [],
            "groupEdges": overview_raw.get("groupEdges") or [],
        }
        if overview_raw.get("nodeOrder"):
            overview["nodeOrder"] = overview_raw.get("nodeOrder") or []
        return {
            "meta": meta,
            "overview": overview,
            "subProjects": raw.get("subProjects") or {},
        }

    nodes = raw.get("nodes") or []
    edges = raw.get("edges") or []

    if not nodes and not edges:
        return {
            "meta": meta,
            "overview": {"nodes": [], "edges": []},
            "subProjects": {},
        }

    return {
        "meta": meta,
        "overview": {"nodes": [], "edges": []},
        "subProjects": {
            "main": {
                "meta": {"label": "Main"},
                "nodes": nodes,
                "edges": edges,
            },
        },
    }


def node_label(node: dict) -> str:
    label = node.get("label") or "Unnamed"
    if isinstance(label, str):
        return label.replace("\n", " ").strip()
    return str(label)


def node_lookup(nodes: list[dict]) -> dict[str, dict]:
    return {node["id"]: node for node in nodes if node.get("id")}


def apply_node_order(nodes: list[dict], node_order: list[str] | None) -> list[dict]:
    if not nodes:
        return []

    lookup = node_lookup(nodes)
    ordered: list[dict] = []
    seen: set[str] = set()

    for node_id in node_order or []:
        if node_id in lookup and node_id not in seen:
            ordered.append(lookup[node_id])
            seen.add(node_id)

    for node in nodes:
        node_id = node.get("id")
        if node_id and node_id not in seen:
            ordered.append(node)

    return ordered


def order_nodes_by_dependencies(nodes: list[dict], edges: list[dict]) -> list[dict]:
    if not nodes:
        return []

    lookup = node_lookup(nodes)
    incoming = {node_id: 0 for node_id in lookup}
    adjacency: dict[str, list[str]] = {node_id: [] for node_id in lookup}

    for edge in edges:
        source = edge.get("from")
        target = edge.get("to")
        if source in lookup and target in lookup and source != target:
            adjacency[source].append(target)
            incoming[target] = incoming.get(target, 0) + 1

    queue = [node_id for node_id, count in incoming.items() if count == 0]
    queue.sort(key=lambda node_id: node_label(lookup[node_id]).lower())
    ordered_ids: list[str] = []

    while queue:
        current = queue.pop(0)
        ordered_ids.append(current)
        for target in sorted(adjacency.get(current, []), key=lambda node_id: node_label(lookup[node_id]).lower()):
            incoming[target] -= 1
            if incoming[target] == 0:
                queue.append(target)
                queue.sort(key=lambda node_id: node_label(lookup[node_id]).lower())

    remaining = [node_id for node_id in lookup if node_id not in ordered_ids]
    remaining.sort(key=lambda node_id: node_label(lookup[node_id]).lower())
    ordered_ids.extend(remaining)

    return [lookup[node_id] for node_id in ordered_ids]


def order_nodes(nodes: list[dict], edges: list[dict], node_order: list[str] | None = None) -> list[dict]:
    if node_order:
        return apply_node_order(nodes, node_order)
    return order_nodes_by_dependencies(nodes, edges)


def sanitize_sheet_name(name: str, used: set[str]) -> str:
    cleaned = INVALID_SHEET_CHARS.sub("_", name.strip())[:31] or "Scope"
    candidate = cleaned
    index = 1
    while candidate in used:
        suffix = f"_{index}"
        candidate = f"{cleaned[:31 - len(suffix)]}{suffix}"
        index += 1
    used.add(candidate)
    return candidate


def slugify_label(name: str) -> str:
    cleaned = name.strip().lower().replace(" ", "_")
    return re.sub(r"[^a-z0-9_-]", "", cleaned) or "module"


def resolve_module_items(overview: dict, sub_projects: dict) -> list[tuple[str, str, dict]]:
    items: list[tuple[str, str, dict]] = []
    overview_nodes = overview.get("nodes") or []

    if overview_nodes:
        module_nodes = [
            node for node in overview_nodes
            if resolve_node_type(node.get("type")) == "subproject"
        ]
        node_order = overview.get("nodeOrder") or []
        if node_order:
            module_nodes = apply_node_order(module_nodes, node_order)

        for node in module_nodes:
            slug = node.get("slug") or slugify_label(node_label(node))
            module_data = sub_projects.get(slug) or {
                "meta": {"label": node_label(node)},
                "nodes": [],
                "edges": [],
            }
            label = module_data.get("meta", {}).get("label") or node_label(node)
            items.append((slug, label, module_data))
        return items

    for slug, module_data in sub_projects.items():
        label = module_data.get("meta", {}).get("label") or slug
        items.append((slug, label, module_data))

    return items


def encode_ref(**parts) -> str:
    return "|".join(f"{key}={value}" for key, value in parts.items() if value is not None)


def decode_ref(raw) -> dict:
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    text = str(raw).strip()
    if not text:
        return {}
    if text.startswith("{"):
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return {}
    result = {}
    for piece in text.split("|"):
        if "=" in piece:
            key, value = piece.split("=", 1)
            result[key] = value
    return result


def resolve_attachment_path(value: str, attachments_dir: str) -> str | None:
    if not value or not attachments_dir:
        return None
    text = str(value).strip()
    match = re.search(r"/api/attachments/([^/?#]+)", text)
    filename = match.group(1) if match else os.path.basename(text)
    if not filename:
        return None
    path = os.path.join(attachments_dir, filename)
    return path if os.path.isfile(path) else None


def image_pixel_size(path: str) -> tuple[int, int] | None:
    try:
        with open(path, "rb") as handle:
            header = handle.read(32)
    except OSError:
        return None

    if header[:8] == b"\x89PNG\r\n\x1a\n" and len(header) >= 24:
        width, height = struct.unpack(">II", header[16:24])
        return int(width), int(height)

    if header[:2] == b"\xff\xd8":
        with open(path, "rb") as handle:
            handle.read(2)
            while True:
                marker = handle.read(2)
                if len(marker) < 2:
                    break
                if marker[0] != 0xFF:
                    break
                if marker[1] in {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}:
                    handle.read(3)
                    sample = handle.read(4)
                    if len(sample) == 4:
                        height, width = struct.unpack(">HH", sample)
                        return int(width), int(height)
                    break
                length_bytes = handle.read(2)
                if len(length_bytes) < 2:
                    break
                length = struct.unpack(">H", length_bytes)[0]
                handle.seek(length - 2, 1)
    return None


def cell_size_pixels(col_width_chars: float, row_height_points: float) -> tuple[int, int]:
    # Excel pixel conversion varies by font/DPI; stay slightly under the common formula
    # so floating images do not overflow the cell border.
    width_px = max(1, int(7 * col_width_chars + 5) - 4)
    height_px = max(1, int(row_height_points * 96 / 72) - 2)
    return width_px, height_px


def image_fit_options(
    image_path: str,
    col_width_chars: float,
    row_height_points: float,
    margin_px: int = 10,
) -> dict:
    """Scale an image to stay fully inside the target cell (with padding)."""
    size = image_pixel_size(image_path)
    cell_w, cell_h = cell_size_pixels(col_width_chars, row_height_points)
    pad = max(2, margin_px)
    avail_w = max(1, cell_w - pad * 2)
    avail_h = max(1, cell_h - pad * 2)

    if not size:
        return {
            "x_offset": pad,
            "y_offset": pad,
            "object_position": 1,
        }

    img_w, img_h = max(1, size[0]), max(1, size[1])
    # Extra shrink: Excel's rendered cell size is often a few px smaller than the formula.
    scale = min(avail_w / img_w, avail_h / img_h) * 0.94
    display_w = img_w * scale
    display_h = img_h * scale
    return {
        "x_scale": scale,
        "y_scale": scale,
        "x_offset": max(pad, int((cell_w - display_w) / 2)),
        "y_offset": max(pad, int((cell_h - display_h) / 2)),
        "object_position": 1,
    }


def cell_text(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


_XLSX_MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_XLSX_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_XLSX_PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
_XLSX_XLRD_NS = "http://schemas.microsoft.com/office/spreadsheetml/2017/richdata"
_XLSX_RICH_REL_NS = "http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel"


def _xlsx_tag(ns: str, name: str) -> str:
    return f"{{{ns}}}{name}"


def _xlsx_col_index(col_letters: str) -> int:
    index = 0
    for char in col_letters.upper():
        index = index * 26 + (ord(char) - ord("A") + 1)
    return index


def _xlsx_parse_cell_ref(ref: str) -> tuple[int, int] | None:
    match = re.match(r"^([A-Za-z]+)(\d+)$", (ref or "").strip())
    if not match:
        return None
    return int(match.group(2)), _xlsx_col_index(match.group(1))


def _xlsx_read_xml(zip_file: zipfile.ZipFile, path: str) -> ET.Element | None:
    try:
        return ET.fromstring(zip_file.read(path))
    except (KeyError, ET.ParseError):
        return None


def _xlsx_sheet_path(zip_file: zipfile.ZipFile, sheet_name: str) -> str | None:
    workbook = _xlsx_read_xml(zip_file, "xl/workbook.xml")
    workbook_rels = _xlsx_read_xml(zip_file, "xl/_rels/workbook.xml.rels")
    if workbook is None or workbook_rels is None:
        return None

    rel_map = {
        rel.get("Id"): rel.get("Target")
        for rel in workbook_rels.findall(f"{{{_XLSX_PKG_REL_NS}}}Relationship")
    }
    sheets = workbook.find(f"{{{_XLSX_MAIN_NS}}}sheets")
    if sheets is None:
        return None

    for sheet in sheets.findall(f"{{{_XLSX_MAIN_NS}}}sheet"):
        if sheet.get("name") != sheet_name:
            continue
        target = rel_map.get(sheet.get(f"{{{_XLSX_REL_NS}}}id"))
        if not target:
            return None
        return target if target.startswith("xl/") else f"xl/{target.lstrip('/')}"
    return None


def _xlsx_rich_image_paths(zip_file: zipfile.ZipFile) -> list[str]:
    rels_root = _xlsx_read_xml(zip_file, "xl/richData/_rels/richValueRel.xml.rels")
    if rels_root is None:
        return []

    paths: list[str] = []
    for rel in rels_root.findall(f"{{{_XLSX_PKG_REL_NS}}}Relationship"):
        target = rel.get("Target") or ""
        if target.startswith("../"):
            target = "xl/" + target[3:]
        elif not target.startswith("xl/"):
            target = f"xl/richData/{target.lstrip('/')}"
        paths.append(target.replace("\\", "/"))
    return paths


def _xlsx_rich_value_rel_ids(zip_file: zipfile.ZipFile) -> list[str | None]:
    rels_root = _xlsx_read_xml(zip_file, "xl/richData/_rels/richValueRel.xml.rels")
    rich_root = _xlsx_read_xml(zip_file, "xl/richData/richValueRel.xml")
    if rels_root is None or rich_root is None:
        return []

    rel_targets = {
        rel.get("Id"): rel.get("Target")
        for rel in rels_root.findall(f"{{{_XLSX_PKG_REL_NS}}}Relationship")
    }
    rel_ids: list[str | None] = []
    for rel in rich_root.findall(f"{{{_XLSX_RICH_REL_NS}}}rel"):
        rel_id = rel.get(f"{{{_XLSX_REL_NS}}}id")
        target = rel_targets.get(rel_id)
        if not target:
            rel_ids.append(None)
            continue
        if target.startswith("../"):
            target = "xl/" + target[3:]
        elif not target.startswith("xl/"):
            target = f"xl/richData/{target.lstrip('/')}"
        rel_ids.append(target.replace("\\", "/"))
    return rel_ids


def _xlsx_rich_value_image_index(metadata_root: ET.Element, vm: int) -> int | None:
    value_metadata = metadata_root.find(f"{{{_XLSX_MAIN_NS}}}valueMetadata")
    if value_metadata is None or vm < 1:
        return None

    blocks = value_metadata.findall(f"{{{_XLSX_MAIN_NS}}}bk")
    if vm > len(blocks):
        return None

    rc = blocks[vm - 1].find(f"{{{_XLSX_MAIN_NS}}}rc")
    if rc is None:
        return None

    future_index = int(rc.get("v", "0"))
    for future_metadata in metadata_root.findall(f"{{{_XLSX_MAIN_NS}}}futureMetadata"):
        if future_metadata.get("name") != "XLRICHVALUE":
            continue
        future_blocks = future_metadata.findall(f"{{{_XLSX_MAIN_NS}}}bk")
        if future_index >= len(future_blocks):
            return None
        rvb = future_blocks[future_index].find(f".//{{{_XLSX_XLRD_NS}}}rvb")
        if rvb is None:
            return None
        return int(rvb.get("i", "0"))
    return None


def _xlsx_rich_rel_index(rv_index: int, zip_file: zipfile.ZipFile) -> int | None:
    rich_root = _xlsx_read_xml(zip_file, "xl/richData/rdrichvalue.xml")
    if rich_root is None:
        return None

    rich_values = rich_root.findall(f"{{{_XLSX_XLRD_NS}}}rv")
    if rv_index < 0 or rv_index >= len(rich_values):
        return None

    values = rich_values[rv_index].findall(f"{{{_XLSX_XLRD_NS}}}v")
    if not values:
        return None
    return int(values[0].text or "0")


def extract_rich_cell_images(file_bytes: bytes, sheet_name: str) -> dict[tuple[int, int], bytes]:
    """Extract Excel 'Place in Cell' images keyed by 1-based (row, col)."""
    images: dict[tuple[int, int], bytes] = {}
    try:
        with zipfile.ZipFile(io.BytesIO(file_bytes)) as zip_file:
            sheet_path = _xlsx_sheet_path(zip_file, sheet_name)
            metadata_root = _xlsx_read_xml(zip_file, "xl/metadata.xml")
            if not sheet_path or metadata_root is None:
                return images

            sheet_root = _xlsx_read_xml(zip_file, sheet_path)
            if sheet_root is None:
                return images

            rel_paths = _xlsx_rich_value_rel_ids(zip_file)
            if not rel_paths:
                rel_paths = _xlsx_rich_image_paths(zip_file)

            for cell in sheet_root.findall(f".//{{{_XLSX_MAIN_NS}}}c"):
                vm_raw = cell.get("vm")
                if not vm_raw:
                    continue
                coords = _xlsx_parse_cell_ref(cell.get("r", ""))
                if not coords:
                    continue

                rv_index = _xlsx_rich_value_image_index(metadata_root, int(vm_raw))
                if rv_index is None:
                    continue
                rel_index = _xlsx_rich_rel_index(rv_index, zip_file)
                if rel_index is None or rel_index >= len(rel_paths):
                    continue
                media_path = rel_paths[rel_index]
                if not media_path:
                    continue
                try:
                    images[coords] = zip_file.read(media_path)
                except KeyError:
                    continue
    except (zipfile.BadZipFile, ValueError, ET.ParseError):
        return images
    return images
