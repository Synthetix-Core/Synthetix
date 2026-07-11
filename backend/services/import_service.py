import io
import json
import re

from openpyxl import load_workbook

from backend.runtime import get_attachment_service, get_project_service
from backend.services.excel_format import (
    DATA_START_COL,
    LEGACY_DATA_START_COL,
    LEGACY_META_COL,
    LEGACY_REF_COL,
    META_SHEET,
    README_SHEET,
    VALUE_COL,
    LEGACY_FIELD_COL,
    cell_text,
    decode_ref,
    dependency_key,
    extract_rich_cell_images,
    new_id,
    node_type_key,
    normalize_project,
    parse_field_value,
    resolve_import_field_layout,
    slugify_label,
    split_import_row_values,
)

SAFE_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9_-]+$")
KNOWN_RECORDS = {
    "scope", "overview_hdr", "overview_mod_hdr", "overview_mod", "overview_dep_hdr", "overview_dep",
    "module", "step_hdr", "step", "field_hdr", "field", "dep_hdr", "dep",
    "exit_tgt_hdr", "exit_tgt",
}


class ImportService:
    @property
    def project_service(self):
        return get_project_service()

    @property
    def attachments(self):
        return get_attachment_service()

    def import_excel(self, file_bytes: bytes, mode: str = "merge") -> list[dict]:
        workbook = load_workbook(io.BytesIO(file_bytes), data_only=True)
        meta_index = self._load_meta_index(workbook)
        rich_images_by_sheet = {
            sheet_name: extract_rich_cell_images(file_bytes, sheet_name)
            for sheet_name in workbook.sheetnames
            if sheet_name != README_SHEET and not sheet_name.startswith("_")
        }
        results = []

        for sheet_name in workbook.sheetnames:
            if sheet_name == README_SHEET or sheet_name.startswith("_"):
                continue

            worksheet = workbook[sheet_name]
            scope_name = self._resolve_scope_name(worksheet, sheet_name, meta_index)
            if not scope_name or not SAFE_NAME_PATTERN.match(scope_name):
                raise ValueError(
                    f"Invalid scope name '{scope_name}' in sheet '{sheet_name}'. "
                    "Use letters, numbers, _ and - only."
                )

            legacy_layout = self._is_legacy_layout(worksheet, meta_index)
            merged_values = self._build_merged_value_map(worksheet)
            images_by_cell = self._extract_images_by_cell(worksheet)
            images_by_cell.update(rich_images_by_sheet.get(sheet_name, {}))

            payload = self._parse_scope_sheet(
                worksheet,
                sheet_name,
                scope_name,
                meta_index,
                legacy_layout,
                merged_values,
                images_by_cell,
            )
            existing = self.project_service.load_project(scope_name)
            has_existing = bool(
                existing.get("nodes")
                or existing.get("subProjects")
                or existing.get("overview", {}).get("nodes")
            )

            if mode == "replace" or not has_existing:
                final_payload = payload
            else:
                final_payload = self._merge_payload(existing, payload)

            self.project_service.save_project(scope_name, final_payload, revive_deleted=True)
            results.append({
                "name": scope_name,
                "mode": "replace" if mode == "replace" or not has_existing else "merge",
            })

        if not results:
            raise ValueError("No test scope sheets found in this Excel file.")

        return results

    def _load_meta_index(self, workbook) -> dict[tuple[str, int], tuple[str, dict]]:
        if META_SHEET not in workbook.sheetnames:
            return {}

        worksheet = workbook[META_SHEET]
        index: dict[tuple[str, int], tuple[str, dict]] = {}
        for row in worksheet.iter_rows(min_row=2, values_only=True):
            if not row or not row[0]:
                continue
            sheet_name = cell_text(row[1])
            row_number = row[2]
            record = cell_text(row[3])
            ref = decode_ref(row[4] if len(row) > 4 else None)
            if sheet_name and row_number:
                index[(sheet_name, int(row_number))] = (record, ref)
        return index

    def _is_legacy_layout(self, worksheet, meta_index: dict) -> bool:
        if meta_index:
            return False
        record = cell_text(worksheet.cell(1, LEGACY_META_COL + 1).value)
        return record == "scope"

    def _build_merged_value_map(self, worksheet) -> dict[tuple[int, int], str]:
        values: dict[tuple[int, int], str] = {}
        for merged_range in worksheet.merged_cells.ranges:
            min_col, min_row, max_col, max_row = merged_range.bounds
            top_left = worksheet.cell(min_row, min_col).value
            for row in range(min_row, max_row + 1):
                for col in range(min_col, max_col + 1):
                    values[(row, col)] = cell_text(top_left)
        return values

    def _cell_value(self, worksheet, row_idx: int, col_idx: int, merged_values: dict) -> str:
        if (row_idx, col_idx) in merged_values:
            return merged_values[(row_idx, col_idx)]
        return cell_text(worksheet.cell(row_idx, col_idx).value)

    def _extract_images_by_cell(self, worksheet) -> dict[tuple[int, int], bytes]:
        images: dict[tuple[int, int], bytes] = {}
        for image in getattr(worksheet, "_images", []) or []:
            anchor = getattr(image, "anchor", None)
            if not anchor or not hasattr(anchor, "_from"):
                continue
            row = anchor._from.row + 1
            col = anchor._from.col + 1
            data = self._read_image_bytes(image)
            if data:
                images[(row, col)] = data
        return images

    def _read_image_bytes(self, image) -> bytes | None:
        if hasattr(image, "_data") and callable(image._data):
            try:
                return image._data() # type: ignore
            except Exception:
                pass
        path = getattr(image, "path", None)
        if path:
            try:
                with open(path, "rb") as handle:
                    return handle.read()
            except OSError:
                return None
        ref = getattr(image, "ref", None)
        if isinstance(ref, (bytes, bytearray)):
            return bytes(ref)
        return None

    def _resolve_scope_name(self, worksheet, sheet_name: str, meta_index: dict) -> str:
        for row_idx in range(1, 6):
            meta = meta_index.get((sheet_name, row_idx))
            if meta and meta[0] == "scope":
                if meta[1].get("name"):
                    return meta[1]["name"]
            record = cell_text(worksheet.cell(row_idx, LEGACY_META_COL + 1).value)
            if record == "scope":
                ref = decode_ref(worksheet.cell(row_idx, LEGACY_REF_COL + 1).value)
                if ref.get("name"):
                    return ref["name"]
            title_col = LEGACY_DATA_START_COL + 1 if record == "scope" else DATA_START_COL + 1
            title = cell_text(worksheet.cell(row_idx, title_col).value)
            if title.upper().startswith("TEST SCOPE:"):
                return title.split(":", 1)[1].strip()
        return sheet_name

    def _parse_scope_sheet(
        self,
        worksheet,
        sheet_name: str,
        scope_name: str,
        meta_index: dict,
        legacy_layout: bool,
        merged_values: dict,
        images_by_cell: dict,
    ) -> dict:
        meta = {"name": scope_name, "description": ""}
        overview_nodes: list[dict] = []
        overview_edges: list[dict] = []
        sub_projects: dict[str, dict] = {}

        current_module_slug: str | None = None
        current_module_label = ""
        module_slug_order: list[str] = []
        overview_node_by_label: dict[str, dict] = {}
        step_by_label: dict[str, dict] = {}
        step_by_id: dict[str, dict] = {}
        pending_tables: dict[str, dict] = {}

        data_start = LEGACY_DATA_START_COL if legacy_layout else DATA_START_COL
        value_col = data_start + VALUE_COL if legacy_layout else DATA_START_COL + VALUE_COL

        for row_idx, row in enumerate(worksheet.iter_rows(min_row=1, values_only=True), start=1):
            if not row or all(cell is None or str(cell).strip() == "" for cell in row):
                continue

            meta_entry = meta_index.get((sheet_name, row_idx))
            if meta_entry:
                record, ref = meta_entry
                cells = [cell_text(row[index]) if len(row) > index else "" for index in range(data_start, data_start + 8)]
            else:
                legacy_record = cell_text(row[LEGACY_META_COL] if len(row) > LEGACY_META_COL else None)
                legacy_ref = decode_ref(row[LEGACY_REF_COL] if len(row) > LEGACY_REF_COL else None)
                if legacy_layout and legacy_record in KNOWN_RECORDS:
                    record, ref = legacy_record, legacy_ref
                    cells = [cell_text(row[index]) if len(row) > index else "" for index in range(data_start, data_start + 8)]
                else:
                    continue

            if record == "scope":
                continue

            if record == "overview_mod":
                node_id = ref.get("id") or new_id()
                slug = ref.get("slug") or slugify_label(cells[1] or cells[0])
                node = {
                    "id": node_id,
                    "label": cells[1] or slug,
                    "type": "subproject",
                    "slug": slug,
                    "description": cells[3] if len(cells) > 3 else "",
                    "tags": [tag.strip() for tag in cells[4].split(",") if tag.strip()] if len(cells) > 4 and cells[4] else [],
                    "notes": cells[5] if len(cells) > 5 else "",
                    "sections": [],
                }
                overview_nodes.append(node)
                overview_node_by_label[node["label"].lower()] = node
                sub_projects.setdefault(slug, {"meta": {"label": node["label"]}, "nodes": [], "edges": []})
                continue

            if record == "overview_dep":
                overview_edges.append({
                    "id": ref.get("id") or new_id(),
                    "from": ref.get("from_id") or self._find_overview_id(cells[0], overview_node_by_label),
                    "to": ref.get("to_id") or self._find_overview_id(cells[1], overview_node_by_label),
                    "dependency": dependency_key(cells[2] if len(cells) > 2 else "required"),
                })
                continue

            if record == "module":
                current_module_slug = ref.get("slug") or slugify_label(cells[0] or "module")
                current_module_label = ref.get("label") or cells[0] or current_module_slug
                sub_projects.setdefault(current_module_slug, {
                    "meta": {"label": current_module_label},
                    "nodes": [],
                    "edges": [],
                })
                if current_module_slug not in module_slug_order:
                    module_slug_order.append(current_module_slug)
                step_by_label = {}
                step_by_id = {}
                continue

            if not current_module_slug:
                if record in {"step", "field", "dep"}:
                    current_module_slug = ref.get("slug") or "main"
                    sub_projects.setdefault(current_module_slug, {
                        "meta": {"label": current_module_slug.title()},
                        "nodes": [],
                        "edges": [],
                    })
                else:
                    continue

            module = sub_projects[current_module_slug]

            if record == "step":
                step_id = ref.get("id") or new_id()
                step_type = node_type_key(cells[2] if len(cells) > 2 else "feature")
                step = {
                    "id": step_id,
                    "label": cells[1] or f"Step {cells[0]}",
                    "type": step_type,
                    "tags": [tag.strip() for tag in cells[3].split(",") if tag.strip()] if len(cells) > 3 and cells[3] else [],
                    "notes": cells[4] if len(cells) > 4 else "",
                    "sections": [],
                }
                if step_type == "output":
                    step["targets"] = []
                module["nodes"].append(step)
                step_by_id[step_id] = step
                step_by_label[step["label"].lower()] = step
                continue

            if record == "field":
                step_num = self._cell_value(worksheet, row_idx, data_start + 1, merged_values)
                step_name = self._cell_value(worksheet, row_idx, data_start + 2, merged_values)
                field_cells = list(cells)
                if step_num:
                    field_cells[0] = step_num
                if step_name:
                    field_cells[1] = step_name

                step = self._resolve_step(ref, field_cells, step_by_id, step_by_label, module)
                if not step:
                    continue

                section_id = ref.get("section_id") or new_id()
                section_title = field_cells[2] if len(field_cells) > 2 else "General"
                field_type, value_start = resolve_import_field_layout(ref, field_cells)
                field_label = ref.get("field_label") or ""
                if not field_label and value_start > VALUE_COL and len(field_cells) > LEGACY_FIELD_COL:
                    field_label = field_cells[LEGACY_FIELD_COL]
                field_value = field_cells[value_start] if len(field_cells) > value_start else ""

                if field_type == "table":
                    field_id = ref.get("field_id") or new_id()
                    table_part = ref.get("table_part")
                    if table_part == "label":
                        pending_tables.setdefault(field_id, {"columns": [], "rows": []})
                        field_value = json.dumps(pending_tables[field_id], ensure_ascii=False)
                    elif table_part == "header":
                        columns = split_import_row_values(field_cells, value_start)
                        if not columns:
                            columns = ["Column 1"]
                        pending_tables[field_id] = {"columns": columns, "rows": []}
                        field_value = json.dumps(pending_tables[field_id], ensure_ascii=False)
                    elif table_part == "row":
                        pending = pending_tables.get(field_id)
                        if not pending:
                            pending = {"columns": [], "rows": []}
                            pending_tables[field_id] = pending
                        width = max(len(pending.get("columns") or []), 1)
                        if not pending["columns"]:
                            row_values = split_import_row_values(field_cells, value_start)
                            pending["columns"] = [
                                f"Column {index + 1}" for index in range(max(len(row_values), 1))
                            ]
                            width = len(pending["columns"])
                        pending["rows"].append(split_import_row_values(field_cells, value_start, width))
                        field_value = json.dumps(pending, ensure_ascii=False)
                    else:
                        field_value = parse_field_value(field_value, "table")

                if field_type == "image" or ref.get("image") == "1":
                    image_bytes = images_by_cell.get((row_idx, value_col))
                    if image_bytes:
                        ext = ".png"
                        field_value = self.attachments.save_bytes(image_bytes, ext)["url"]
                    elif ref.get("image_url"):
                        field_value = ref["image_url"]
                    elif field_value and field_value.startswith("/api/attachments/"):
                        pass
                    else:
                        field_value = ""

                if not any(section.get("id") == section_id for section in step["sections"]):
                    step["sections"].append({
                        "id": section_id,
                        "title": section_title or "General",
                        "fields": [],
                    })

                section = next(item for item in step["sections"] if item.get("id") == section_id)
                field_id = ref.get("field_id") or new_id()
                existing = next((field for field in section["fields"] if field.get("id") == field_id), None)
                field_payload = {
                    "id": field_id,
                    "label": field_label,
                    "type": field_type,
                    "value": self._normalize_import_value(field_value, field_type),
                }
                if existing:
                    existing.update(field_payload)
                else:
                    section["fields"].append(field_payload)
                continue

            if record == "dep":
                module["edges"].append({
                    "id": ref.get("id") or new_id(),
                    "from": ref.get("from_id") or self._find_step_id(cells[0], step_by_label, module),
                    "to": ref.get("to_id") or self._find_step_id(cells[1], step_by_label, module),
                    "dependency": dependency_key(cells[2] if len(cells) > 2 else "required"),
                })
                continue

            if record == "exit_tgt":
                step = None
                if ref.get("step_id") and ref["step_id"] in step_by_id:
                    step = step_by_id[ref["step_id"]]
                else:
                    step = self._find_step_id(cells[0], step_by_label, module)
                if not step:
                    continue
                if step.get("type") != "output":
                    step["type"] = "output"
                step.setdefault("targets", []).append({
                    "slug": ref.get("slug") or slugify_label(cells[1] if len(cells) > 1 else ""),
                    "dependency": dependency_key(cells[2] if len(cells) > 2 else "required"),
                })

        overview_order = self._apply_import_node_orders(overview_nodes, module_slug_order, sub_projects)

        if overview_nodes:
            overview_payload: dict = {"nodes": overview_nodes, "edges": overview_edges}
            if overview_order:
                overview_payload["nodeOrder"] = overview_order
            return normalize_project({
                "meta": meta,
                "overview": overview_payload,
                "subProjects": sub_projects,
            })

        if not sub_projects:
            sub_projects = {"main": {"meta": {"label": "Main"}, "nodes": [], "edges": []}}

        return normalize_project({
            "meta": meta,
            "overview": {"nodes": [], "edges": []},
            "subProjects": sub_projects,
        })

    def _apply_import_node_orders(
        self,
        overview_nodes: list[dict],
        module_slug_order: list[str],
        sub_projects: dict[str, dict],
    ) -> list[str] | None:
        for module in sub_projects.values():
            nodes = module.get("nodes") or []
            node_order = [node["id"] for node in nodes if node.get("id")]
            if node_order:
                module.setdefault("meta", {})["nodeOrder"] = node_order

        if not overview_nodes:
            return None

        if module_slug_order:
            slug_to_id = {
                node.get("slug"): node.get("id")
                for node in overview_nodes
                if node.get("slug") and node.get("id")
            }
            overview_order = [slug_to_id[slug] for slug in module_slug_order if slug in slug_to_id]
            if overview_order:
                return overview_order

        overview_order = [node["id"] for node in overview_nodes if node.get("id")]
        return overview_order or None

    def _resolve_step(self, ref: dict, cells: list[str], step_by_id: dict, step_by_label: dict, module: dict) -> dict | None:
        step_id = ref.get("step_id")
        if step_id and step_id in step_by_id:
            return step_by_id[step_id]

        label = (cells[1] if len(cells) > 1 else "").lower()
        if label and label in step_by_label:
            return step_by_label[label]

        if step_id:
            step = {
                "id": step_id,
                "label": cells[1] or "Unnamed",
                "type": "feature",
                "tags": [],
                "notes": "",
                "sections": [],
            }
            module["nodes"].append(step)
            step_by_id[step_id] = step
            step_by_label[step["label"].lower()] = step
            return step

        return None

    def _find_overview_id(self, label: str, lookup: dict[str, dict]) -> str:
        node = lookup.get(label.lower())
        if node:
            return node["id"]
        new_node_id = new_id()
        slug = slugify_label(label or "module")
        lookup[label.lower()] = {
            "id": new_node_id,
            "label": label or slug,
            "type": "subproject",
            "slug": slug,
            "description": "",
            "tags": [],
            "notes": "",
            "sections": [],
        }
        return new_node_id

    def _find_step_id(self, label: str, lookup: dict[str, dict], module: dict) -> str:
        step = lookup.get(label.lower())
        if step:
            return step["id"]
        step_id = new_id()
        step = {
            "id": step_id,
            "label": label or "Unnamed",
            "type": "feature",
            "tags": [],
            "notes": "",
            "sections": [],
        }
        module["nodes"].append(step)
        lookup[label.lower()] = step
        return step_id

    def _normalize_import_value(self, raw: str, field_type: str) -> str:
        text = (raw or "").strip()
        if field_type == "yesno":
            return "yes" if text.lower() in {"yes", "true", "oui", "1"} else "no"
        if field_type == "coordinates":
            cleaned = text.replace("X:", "").replace("Y:", "").replace("·", ",")
            parts = [part.strip() for part in cleaned.split(",") if part.strip()]
            if len(parts) >= 2:
                return f"{parts[0]},{parts[1]}"
        if field_type == "table":
            return parse_field_value(text, "table")
        return text

    def _merge_payload(self, existing: dict, incoming: dict) -> dict:
        existing_norm = normalize_project(existing)
        incoming_norm = normalize_project(incoming)

        merged = {
            "meta": {
                **existing_norm.get("meta", {}),
                **incoming_norm.get("meta", {}),
            },
            "overview": incoming_norm.get("overview") or existing_norm.get("overview"),
            "subProjects": dict(existing_norm.get("subProjects") or {}),
        }

        for slug, module in (incoming_norm.get("subProjects") or {}).items():
            merged["subProjects"][slug] = module

        return merged
