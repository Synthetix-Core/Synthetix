"""Excel workbook export for test scopes (styled sheets + round-trip meta)."""

import io
import json
import re
from datetime import datetime, timezone

import xlsxwriter

from backend.runtime import get_profile_paths, get_project_service
from backend.services.excel_format import (
    DATA_START_COL,
    EXPORT_FORMAT_VERSION,
    META_SHEET,
    README_SHEET,
    VALUE_COL,
    dependency_label,
    encode_ref,
    format_field_value,
    image_pixel_size,
    node_label,
    node_lookup,
    node_type_label,
    normalize_project,
    normalize_sections,
    order_nodes,
    parse_table_field_value,
    resolve_attachment_path,
    resolve_module_items,
    resolve_node_type,
    sanitize_sheet_name,
    slugify_label,
    image_fit_options,
)

DEFAULT_OPTIONS = {
    "includeOverview": True,
    "includeModules": True,
    "includeSteps": True,
    "includeTestData": True,
    "includeDependencies": True,
    "includeTags": True,
    "includeNotes": True,
}

LAST_COL = 3
VALUE_COL_WIDTH = 20
TABLE_COL_WIDTH_MIN = 10
TABLE_COL_WIDTH_MAX = 24
IMAGE_COL_WIDTH = 54
IMAGE_ROW_HEIGHT_MIN = 110
IMAGE_ROW_HEIGHT_MAX = 240


class ExportService:
    def __init__(self) -> None:
        self._meta_entries: list[tuple[str, str, int, str, str]] = []

    @property
    def project_service(self):
        return get_project_service()

    def export_excel(self, scope_names: list[str], options: dict | None = None) -> tuple[bytes, str]:
        if not scope_names:
            raise ValueError("Select at least one test scope to export.")

        merged_options = {**DEFAULT_OPTIONS, **(options or {})}
        self._meta_entries = []
        output = io.BytesIO()
        workbook = xlsxwriter.Workbook(output, {"in_memory": True})
        formats = self._build_formats(workbook)
        used_sheet_names: set[str] = set()

        readme = workbook.add_worksheet(README_SHEET)
        self._write_readme_sheet(readme, formats)

        for scope_name in scope_names:
            raw = self.project_service.load_project(scope_name)
            data = normalize_project(raw)
            sheet_name = sanitize_sheet_name(scope_name, used_sheet_names)
            worksheet = workbook.add_worksheet(sheet_name)
            self._configure_sheet(worksheet)
            self._write_scope_sheet(worksheet, scope_name, sheet_name, data, merged_options, formats)

        self._write_meta_sheet(workbook, formats)
        workbook.close()
        output.seek(0)
        return output.read(), self._build_filename(scope_names)

    def _build_filename(self, scope_names: list[str]) -> str:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
        if len(scope_names) == 1:
            safe = re.sub(r"[^\w\-]+", "_", scope_names[0])
            return f"data_game_{safe}_{stamp}.xlsx"
        return f"data_game_export_{stamp}.xlsx"

    def _configure_sheet(self, worksheet) -> None:
        worksheet.hide_gridlines(2)
        worksheet.set_landscape()
        worksheet.set_paper(9)
        worksheet.set_margins(left=0.5, right=0.5, top=0.55, bottom=0.55)
        worksheet.set_column(DATA_START_COL, DATA_START_COL, 6)
        worksheet.set_column(DATA_START_COL + 1, DATA_START_COL + 1, 28)
        worksheet.set_column(DATA_START_COL + 2, DATA_START_COL + 2, 20)
        worksheet.set_column(DATA_START_COL + VALUE_COL, DATA_START_COL + VALUE_COL, VALUE_COL_WIDTH)

    def _max_value_columns(self, ordered_nodes: list[dict]) -> int:
        max_cols = 1
        for node in ordered_nodes:
            for section in normalize_sections(node):
                for field in section.get("fields") or []:
                    if field.get("type") != "table":
                        continue
                    table_data = parse_table_field_value(field.get("value"))
                    columns = table_data.get("columns") or []
                    max_cols = max(max_cols, len(columns) or 1)
        return max_cols

    def _value_column_widths(self, ordered_nodes: list[dict], max_value_cols: int) -> list[float]:
        samples: list[list[str]] = [[] for _ in range(max_value_cols)]
        has_image = False

        for node in ordered_nodes:
            for section in normalize_sections(node):
                for field in section.get("fields") or []:
                    field_type = field.get("type", "text")
                    if field_type == "image" and field.get("value"):
                        has_image = True
                        samples[0].append("screenshot")
                    elif field_type == "table":
                        table_data = parse_table_field_value(field.get("value"))
                        columns = table_data.get("columns") or ["Column 1"]
                        for index, column_name in enumerate(columns):
                            if index < max_value_cols:
                                samples[index].append(str(column_name))
                        for data_row in table_data.get("rows") or []:
                            for index in range(len(columns)):
                                if index < max_value_cols:
                                    cell = data_row[index] if index < len(data_row) else ""
                                    samples[index].append(str(cell))
                    else:
                        samples[0].append(format_field_value(field))

        widths: list[float] = []
        for index in range(max_value_cols):
            if has_image and index == 0:
                widths.append(IMAGE_COL_WIDTH)
                continue
            if not samples[index]:
                widths.append(VALUE_COL_WIDTH if index == 0 else TABLE_COL_WIDTH_MIN)
                continue
            longest = max(len(text) for text in samples[index])
            widths.append(min(max(longest + 2, TABLE_COL_WIDTH_MIN), TABLE_COL_WIDTH_MAX))
        return widths

    def _apply_value_column_layout(
        self,
        worksheet,
        ordered_nodes: list[dict],
        header_row: int,
        formats: dict,
    ) -> None:
        max_value_cols = self._max_value_columns(ordered_nodes)
        value_end_col = DATA_START_COL + VALUE_COL + max_value_cols - 1
        if max_value_cols > 1:
            worksheet.merge_range(
                header_row,
                DATA_START_COL + VALUE_COL,
                header_row,
                value_end_col,
                "Value",
                formats["table_hdr"],
            )
        else:
            worksheet.write(
                header_row,
                DATA_START_COL + VALUE_COL,
                "Value",
                formats["table_hdr"],
            )

        for offset, width in enumerate(self._value_column_widths(ordered_nodes, max_value_cols)):
            worksheet.set_column(DATA_START_COL + VALUE_COL + offset, DATA_START_COL + VALUE_COL + offset, width)

    def _build_formats(self, workbook: xlsxwriter.Workbook) -> dict:
        border = {"border": 1, "border_color": "#d1d5db", "valign": "top", "text_wrap": True}
        merge = {"border": 1, "border_color": "#d1d5db", "valign": "vcenter", "text_wrap": True}

        formats: dict = {
            "title": workbook.add_format({
                "bold": True, "font_size": 16, "font_color": "#FFFFFF",
                "bg_color": "#0d9488", "align": "left", "valign": "vcenter",
            }),
            "subtitle": workbook.add_format({
                "font_size": 10, "font_color": "#115e59", "bg_color": "#f0fdfa",
                "text_wrap": True, "valign": "top",
            }),
            "summary": workbook.add_format({
                "font_size": 10, "font_color": "#64748b", "italic": True,
            }),
            "section": workbook.add_format({
                "bold": True, "font_size": 11, "font_color": "#134e4a",
                "bg_color": "#ccfbf1", "valign": "vcenter",
            }),
            "module": workbook.add_format({
                "bold": True, "font_size": 12, "font_color": "#FFFFFF",
                "bg_color": "#0e7490", "valign": "vcenter",
            }),
            "block": workbook.add_format({
                "bold": True, "font_size": 10, "font_color": "#475569",
                "bg_color": "#f8fafc", "valign": "vcenter",
            }),
            "table_hdr": workbook.add_format({
                "bold": True, "font_color": "#1e293b", "bg_color": "#e2e8f0",
                **border,
            }),
            "cell": workbook.add_format({**border, "bg_color": "#FFFFFF"}),
            "cell_alt": workbook.add_format({**border, "bg_color": "#f9fafb"}),
            "cell_merge": workbook.add_format({**merge, "bg_color": "#FFFFFF", "bold": True}),
            "cell_merge_alt": workbook.add_format({**merge, "bg_color": "#f9fafb", "bold": True}),
            "section_merge": workbook.add_format({
                **merge, "bg_color": "#f1f5f9", "font_color": "#334155", "bold": True,
            }),
            "section_merge_alt": workbook.add_format({
                **merge, "bg_color": "#f8fafc", "font_color": "#334155", "bold": True,
            }),
            "field_type": workbook.add_format({
                **border, "bg_color": "#FFFFFF", "font_color": "#0369a1", "italic": True,
            }),
            "muted": workbook.add_format({
                "italic": True, "font_color": "#94a3b8", "font_size": 10,
            }),
            "readme_title": workbook.add_format({"bold": True, "font_size": 13, "font_color": "#0d9488"}),
            "readme_body": workbook.add_format({"text_wrap": True, "font_size": 10, "valign": "top"}),
            "meta_hdr": workbook.add_format({"bold": True, "bg_color": "#e2e8f0"}),
        }

        for step_type, bg in {
            "action": "#eff6ff", "check": "#f0fdf4", "input": "#fffbeb",
            "output": "#f5f3ff", "feature": "#f8fafc", "coords": "#ecfeff",
        }.items():
            formats[f"type_{step_type}"] = workbook.add_format({**border, "bg_color": bg})

        return formats

    def _image_row_height(self, image_path: str) -> float:
        size = image_pixel_size(image_path)
        if not size:
            return IMAGE_ROW_HEIGHT_MIN
        img_w, img_h = max(1, size[0]), max(1, size[1])
        # Match image_fit_options: conservative width + side padding so the row
        # is tall enough for the scaled image without overflowing the border.
        cell_w_px = max(1, int(7 * IMAGE_COL_WIDTH + 5) - 4)
        pad = 10
        avail_w = max(1, cell_w_px - pad * 2)
        scale = (avail_w / img_w) * 0.94
        display_h_px = img_h * scale + pad * 2
        height_pt = display_h_px * 72 / 96
        return min(max(height_pt, IMAGE_ROW_HEIGHT_MIN), IMAGE_ROW_HEIGHT_MAX)

    def _scope_summary(self, data: dict) -> str:
        overview = data.get("overview") or {}
        sub_projects = data.get("subProjects") or {}
        modules = resolve_module_items(overview, sub_projects)
        steps = 0
        for _slug, _label, module_data in modules:
            for node in module_data.get("nodes") or []:
                if resolve_node_type(node.get("type")) != "subproject":
                    steps += 1
        return f"{len(modules)} module(s) · {steps} step(s)"

    def _register_meta(self, scope_name: str, sheet_name: str, row: int, record: str, ref: str = "") -> None:
        self._meta_entries.append((scope_name, sheet_name, row + 1, record, ref))

    def _write_meta_sheet(self, workbook, formats: dict) -> None:
        worksheet = workbook.add_worksheet(META_SHEET)
        worksheet.hide()
        worksheet.set_column(0, 4, 20)
        for index, header in enumerate(["Scope", "Sheet", "Row", "Record", "Ref"]):
            worksheet.write(0, index, header, formats["meta_hdr"])
        for index, entry in enumerate(self._meta_entries, start=1):
            for col, value in enumerate(entry):
                worksheet.write(index, col, value)

    def _write_readme_sheet(self, worksheet, formats: dict) -> None:
        worksheet.set_column(0, 0, 72)
        lines = [
            ("Synthetix Platform — Excel export", "readme_title"),
            (f"Format v{EXPORT_FORMAT_VERSION}", "readme_body"),
            ("", "readme_body"),
            ("Each scope sheet is organized as:", "readme_body"),
            ("  Scope header  →  Overview  →  Modules (steps, test data, links)", "readme_body"),
            ("", "readme_body"),
            ("Merged cells group steps and sections in the test data table.", "readme_body"),
            ("Table fields expand inside the Value area (one column per table column).", "readme_body"),
            ("Field names are stored in metadata; the sheet shows Section and Value only.", "readme_body"),
            ("Screenshots are enlarged in the Value column for readability.", "readme_body"),
            ("Editable cells can be re-imported into Synthetix Platform.", "readme_body"),
        ]
        for index, (text, fmt_key) in enumerate(lines):
            worksheet.write(index, 0, text, formats[fmt_key])

    def _merge_banner(self, worksheet, row: int, text: str, fmt) -> None:
        worksheet.merge_range(row, DATA_START_COL, row, LAST_COL, text, fmt)
        worksheet.set_row(row, 22)

    def _merge_block_label(self, worksheet, row: int, text: str, formats: dict) -> None:
        worksheet.merge_range(row, DATA_START_COL, row, LAST_COL, text, formats["block"])
        worksheet.set_row(row, 18)

    def _write_row(
        self,
        worksheet,
        scope_name: str,
        sheet_name: str,
        row: int,
        record: str,
        ref: str,
        values: list,
        formats: dict,
        alt: bool = False,
    ) -> None:
        fmt = formats["cell_alt"] if alt else formats["cell"]
        self._register_meta(scope_name, sheet_name, row, record, ref)
        for offset, value in enumerate(values):
            worksheet.write(row, DATA_START_COL + offset, value, fmt)

    def _write_step_row(
        self,
        worksheet,
        scope_name: str,
        sheet_name: str,
        row: int,
        slug: str,
        node: dict,
        values: list,
        formats: dict,
        alt: bool,
        type_col: int,
    ) -> None:
        self._register_meta(
            scope_name, sheet_name, row, "step",
            encode_ref(id=node.get("id"), slug=slug),
        )
        base_fmt = formats["cell_alt"] if alt else formats["cell"]
        type_fmt = formats.get(
            f"type_{resolve_node_type(node.get('type'))}",
            base_fmt,
        )
        for offset, value in enumerate(values):
            fmt = type_fmt if offset == type_col else base_fmt
            worksheet.write(row, DATA_START_COL + offset, value, fmt)

    def _write_header_row(
        self,
        worksheet,
        scope_name: str,
        sheet_name: str,
        row: int,
        record: str,
        headers: list,
        formats: dict,
    ) -> None:
        self._register_meta(scope_name, sheet_name, row, record, "")
        for offset, header in enumerate(headers):
            worksheet.write(row, DATA_START_COL + offset, header, formats["table_hdr"])

    def _write_scope_sheet(
        self,
        worksheet,
        scope_name: str,
        sheet_name: str,
        data: dict,
        options: dict,
        formats: dict,
    ) -> None:
        row = 0
        meta = data.get("meta") or {}
        exported_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

        self._register_meta(
            scope_name, sheet_name, row, "scope",
            encode_ref(name=scope_name, version=EXPORT_FORMAT_VERSION),
        )
        self._merge_banner(worksheet, row, scope_name, formats["title"])
        row += 1

        description = (meta.get("description") or "").strip()
        release = (meta.get("release") or "").strip()
        meta_lines = [
            line for line in [
                description,
                f"Release: {release}" if release else "",
                f"Exported {exported_at}",
                self._scope_summary(data),
            ] if line
        ]
        worksheet.merge_range(row, DATA_START_COL, row, LAST_COL, "\n".join(meta_lines), formats["subtitle"])
        worksheet.set_row(row, 14 * max(1, len(meta_lines)))
        row += 2

        overview = data.get("overview") or {"nodes": [], "edges": []}
        sub_projects = data.get("subProjects") or {}

        if options.get("includeOverview") and overview.get("nodes"):
            row = self._write_overview(worksheet, scope_name, sheet_name, row, overview, options, formats)
            row += 1

        if options.get("includeModules"):
            module_items = resolve_module_items(overview, sub_projects)
            for index, (slug, module_label, module_data) in enumerate(module_items, start=1):
                row = self._write_module(
                    worksheet, scope_name, sheet_name, row, index, slug, module_label, module_data, options, formats,
                )
                row += 1

        worksheet.freeze_panes(2, DATA_START_COL)

    def _write_overview(
        self,
        worksheet,
        scope_name: str,
        sheet_name: str,
        row: int,
        overview: dict,
        options: dict,
        formats: dict,
    ) -> int:
        self._register_meta(scope_name, sheet_name, row, "overview_hdr", "")
        self._merge_banner(worksheet, row, "Overview — test modules", formats["section"])
        row += 1

        headers = ["#", "Module", "Slug", "Description"]
        if options.get("includeTags"):
            headers.append("Tags")
        if options.get("includeNotes"):
            headers.append("Notes")
        self._write_header_row(worksheet, scope_name, sheet_name, row, "overview_mod_hdr", headers, formats)
        row += 1

        nodes = overview.get("nodes") or []
        for index, node in enumerate(nodes, start=1):
            slug = node.get("slug") or slugify_label(node_label(node))
            values = [index, node_label(node), slug, node.get("description") or ""]
            if options.get("includeTags"):
                values.append(", ".join(node.get("tags") or []))
            if options.get("includeNotes"):
                values.append(node.get("notes") or "")
            self._write_row(
                worksheet, scope_name, sheet_name, row, "overview_mod",
                encode_ref(id=node.get("id"), slug=slug),
                values, formats, alt=index % 2 == 0,
            )
            row += 1

        if options.get("includeDependencies") and overview.get("edges"):
            row += 1
            self._merge_block_label(worksheet, row, "Links between modules", formats)
            row += 1
            self._write_header_row(
                worksheet, scope_name, sheet_name, row, "overview_dep_hdr",
                ["From", "To", "Type"], formats,
            )
            row += 1
            lookup = node_lookup(nodes)
            for edge in overview.get("edges") or []:
                self._write_row(
                    worksheet, scope_name, sheet_name, row, "overview_dep",
                    encode_ref(from_id=edge.get("from"), to_id=edge.get("to"), id=edge.get("id")),
                    [
                        node_label(lookup.get(edge.get("from"), {})),
                        node_label(lookup.get(edge.get("to"), {})),
                        dependency_label(edge.get("dependency", "required")),
                    ],
                    formats,
                )
                row += 1

        return row

    def _write_module(
        self,
        worksheet,
        scope_name: str,
        sheet_name: str,
        row: int,
        module_index: int,
        slug: str,
        module_label: str,
        module_data: dict,
        options: dict,
        formats: dict,
    ) -> int:
        self._register_meta(scope_name, sheet_name, row, "module", encode_ref(slug=slug, label=module_label))
        self._merge_banner(worksheet, row, f"Module {module_index} — {module_label}", formats["module"])
        row += 1

        nodes = module_data.get("nodes") or []
        edges = module_data.get("edges") or []
        node_order = (module_data.get("meta") or {}).get("nodeOrder")
        ordered_nodes = order_nodes(nodes, edges, node_order)
        lookup = node_lookup(nodes)
        step_numbers = {node["id"]: index for index, node in enumerate(ordered_nodes, start=1)}

        if options.get("includeSteps") and ordered_nodes:
            self._merge_block_label(worksheet, row, "Steps", formats)
            row += 1
            step_headers = ["#", "Step", "Type"]
            if options.get("includeTags"):
                step_headers.append("Tags")
            if options.get("includeNotes"):
                step_headers.append("Notes")
            self._write_header_row(worksheet, scope_name, sheet_name, row, "step_hdr", step_headers, formats)
            row += 1

            type_col = 2
            for index, node in enumerate(ordered_nodes, start=1):
                values = [
                    index,
                    node_label(node),
                    node_type_label(node.get("type", "feature")),
                ]
                if options.get("includeTags"):
                    values.append(", ".join(node.get("tags") or []))
                if options.get("includeNotes"):
                    values.append(node.get("notes") or "")
                self._write_step_row(
                    worksheet, scope_name, sheet_name, row, slug, node, values, formats,
                    alt=index % 2 == 0, type_col=type_col,
                )
                row += 1
        elif options.get("includeSteps"):
            worksheet.write(row, DATA_START_COL, "No steps.", formats["muted"])
            row += 1

        if options.get("includeTestData") and ordered_nodes:
            row += 1
            self._merge_block_label(worksheet, row, "Test data", formats)
            row += 1
            self._write_header_row(
                worksheet, scope_name, sheet_name, row, "field_hdr",
                ["Step #", "Step", "Section", ""],
                formats,
            )
            self._apply_value_column_layout(worksheet, ordered_nodes, row, formats)
            row += 1
            row = self._write_test_data_table(
                worksheet, scope_name, sheet_name, row, ordered_nodes, step_numbers, slug, formats,
            )

        if options.get("includeDependencies") and edges:
            row += 1
            self._merge_block_label(worksheet, row, "Step links", formats)
            row += 1
            self._write_header_row(
                worksheet, scope_name, sheet_name, row, "dep_hdr",
                ["From", "To", "Type"], formats,
            )
            row += 1
            for edge in edges:
                self._write_row(
                    worksheet, scope_name, sheet_name, row, "dep",
                    encode_ref(from_id=edge.get("from"), to_id=edge.get("to"), id=edge.get("id"), slug=slug),
                    [
                        node_label(lookup.get(edge.get("from"), {})),
                        node_label(lookup.get(edge.get("to"), {})),
                        dependency_label(edge.get("dependency", "required")),
                    ],
                    formats,
                )
                row += 1

        output_nodes = [
            node for node in ordered_nodes
            if resolve_node_type(node.get("type")) == "output" and (node.get("targets") or [])
        ]
        if options.get("includeDependencies") and output_nodes:
            row += 1
            self._merge_block_label(worksheet, row, "Module exits", formats)
            row += 1
            self._write_header_row(
                worksheet, scope_name, sheet_name, row, "exit_tgt_hdr",
                ["Exit", "Target module", "Type"], formats,
            )
            row += 1
            for node in output_nodes:
                for target in node.get("targets") or []:
                    if not target.get("slug"):
                        continue
                    self._write_row(
                        worksheet, scope_name, sheet_name, row, "exit_tgt",
                        encode_ref(step_id=node.get("id"), slug=target.get("slug"), module_slug=slug),
                        [
                            node_label(node),
                            target.get("slug"),
                            dependency_label(target.get("dependency", "required")),
                        ],
                        formats,
                    )
                    row += 1

        return row

    def _write_test_data_table(
        self,
        worksheet,
        scope_name: str,
        sheet_name: str,
        row: int,
        ordered_nodes: list[dict],
        step_numbers: dict,
        slug: str,
        formats: dict,
    ) -> int:
        alt = False

        for node in ordered_nodes:
            step_num = step_numbers.get(node["id"], 0)
            label = node_label(node)
            sections = normalize_sections(node)
            step_start_row = row
            step_alt = alt

            if not sections:
                self._write_field_row(
                    worksheet, scope_name, sheet_name, row,
                    encode_ref(step_id=node.get("id"), slug=slug),
                    [step_num, label, "", ""],
                    None, formats, alt=alt,
                )
                row += 1
            else:
                for section in sections:
                    section_id = section.get("id")
                    section_title = section.get("title") or "General"
                    fields = section.get("fields") or []
                    section_start_row = row
                    section_alt = alt

                    if not fields:
                        self._write_field_row(
                            worksheet, scope_name, sheet_name, row,
                            encode_ref(step_id=node.get("id"), section_id=section_id, slug=slug),
                            ["", "", section_title, ""],
                            None, formats, alt=alt,
                        )
                        row += 1
                        alt = not alt
                        continue

                    for field in fields:
                        field_type = field.get("type", "text")
                        value = format_field_value(field)
                        image_path = None
                        field_label = field.get("label") or ""
                        base_ref = {
                            "step_id": node.get("id"),
                            "section_id": section_id,
                            "field_id": field.get("id"),
                            "slug": slug,
                            "field_type": field_type,
                            "field_label": field_label,
                            "layout": "v23",
                        }

                        if field_type == "table":
                            table_data = parse_table_field_value(field.get("value"))
                            columns = table_data.get("columns") or []
                            rows = table_data.get("rows") or []
                            if not columns:
                                columns = ["Column 1"]
                            table_width = max(len(columns), 1)
                            value_end_col = DATA_START_COL + VALUE_COL + table_width - 1
                            row_fmt = formats["cell_alt"] if alt else formats["cell"]
                            label_fmt = formats["cell_merge_alt"] if alt else formats["cell_merge"]

                            label_ref = encode_ref(**base_ref, table_part="label")
                            self._write_field_row(
                                worksheet, scope_name, sheet_name, row,
                                label_ref,
                                ["", "", section_title, ""],
                                None,
                                formats,
                                alt=alt,
                            )
                            if table_width > 1:
                                worksheet.merge_range(
                                    row, DATA_START_COL + VALUE_COL,
                                    row, value_end_col,
                                    field_label,
                                    label_fmt,
                                )
                            else:
                                worksheet.write(
                                    row, DATA_START_COL + VALUE_COL, field_label, label_fmt,
                                )
                            row += 1

                            header_ref = encode_ref(**base_ref, table_part="header")
                            self._write_field_row(
                                worksheet, scope_name, sheet_name, row,
                                header_ref,
                                ["", "", "", ""],
                                None,
                                formats,
                                alt=alt,
                            )
                            for col_index, column_name in enumerate(columns):
                                worksheet.write(
                                    row,
                                    DATA_START_COL + VALUE_COL + col_index,
                                    column_name,
                                    formats["table_hdr"],
                                )
                            row += 1

                            for row_index, data_row in enumerate(rows):
                                padded = [
                                    str(data_row[col_index] if col_index < len(data_row) else "")
                                    for col_index in range(len(columns))
                                ]
                                row_ref = encode_ref(**base_ref, table_part="row", table_row=str(row_index))
                                self._write_field_row(
                                    worksheet, scope_name, sheet_name, row,
                                    row_ref,
                                    ["", "", "", ""],
                                    None,
                                    formats,
                                    alt=alt,
                                )
                                for col_index, cell_value in enumerate(padded):
                                    worksheet.write(
                                        row,
                                        DATA_START_COL + VALUE_COL + col_index,
                                        cell_value,
                                        row_fmt,
                                    )
                                row += 1

                            alt = not alt
                            continue

                        field_ref = encode_ref(**base_ref)
                        if field_type == "image":
                            image_path = resolve_attachment_path(value, get_profile_paths().attachments_dir)
                            if image_path:
                                ref_parts = dict(base_ref)
                                ref_parts["image"] = "1"
                                if value:
                                    ref_parts["image_url"] = str(value).strip()
                                field_ref = encode_ref(**ref_parts)

                        self._write_field_row(
                            worksheet, scope_name, sheet_name, row,
                            field_ref,
                            ["", "", section_title, "" if image_path else value],
                            image_path,
                            formats,
                            alt=alt,
                        )
                        row += 1
                        alt = not alt

                    section_end_row = row - 1
                    if section_end_row >= section_start_row:
                        sec_fmt = formats["section_merge_alt"] if section_alt else formats["section_merge"]
                        if section_end_row > section_start_row:
                            worksheet.merge_range(
                                section_start_row, DATA_START_COL + 2,
                                section_end_row, DATA_START_COL + 2,
                                section_title, sec_fmt,
                            )
                        else:
                            worksheet.write(
                                section_start_row, DATA_START_COL + 2, section_title, sec_fmt,
                            )

            step_end_row = row - 1
            if step_end_row >= step_start_row:
                merge_fmt = formats["cell_merge_alt"] if step_alt else formats["cell_merge"]
                if step_end_row > step_start_row:
                    worksheet.merge_range(step_start_row, DATA_START_COL, step_end_row, DATA_START_COL, step_num, merge_fmt)
                    worksheet.merge_range(
                        step_start_row, DATA_START_COL + 1, step_end_row, DATA_START_COL + 1, label, merge_fmt,
                    )
                else:
                    worksheet.write(step_start_row, DATA_START_COL, step_num, merge_fmt)
                    worksheet.write(step_start_row, DATA_START_COL + 1, label, merge_fmt)

        return row

    def _write_field_row(
        self,
        worksheet,
        scope_name: str,
        sheet_name: str,
        row: int,
        ref: str,
        values: list,
        image_path: str | None,
        formats: dict,
        alt: bool = False,
        table_header_from: int | None = None,
    ) -> None:
        row_fmt = formats["cell_alt"] if alt else formats["cell"]
        self._register_meta(scope_name, sheet_name, row, "field", ref)
        for offset, value in enumerate(values):
            if table_header_from is not None and offset >= table_header_from:
                fmt = formats["table_hdr"]
            elif offset == 2 and value:
                fmt = formats["section_merge_alt"] if alt else formats["section_merge"]
            else:
                fmt = row_fmt
            worksheet.write(row, DATA_START_COL + offset, value, fmt)

        if image_path:
            row_height = self._image_row_height(image_path)
            worksheet.set_row(row, row_height)
            image_options = image_fit_options(image_path, IMAGE_COL_WIDTH, row_height, margin_px=10)
            worksheet.insert_image(row, DATA_START_COL + VALUE_COL, image_path, image_options)
