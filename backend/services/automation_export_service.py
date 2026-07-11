"""Export test scopes to automation-friendly formats."""

from __future__ import annotations

import io
import json
import re
import zipfile
from datetime import datetime, timezone

from backend.services.excel_format import (
    normalize_project,
    order_nodes,
    resolve_module_items,
)
from backend.runtime import get_project_service


def _safe_name(value: str) -> str:
    return re.sub(r"[^\w\-]+", "_", (value or "scope").strip()) or "scope"


def _escape_js(value: str) -> str:
    return json.dumps(str(value or ""))


def _escape_ts(value: str) -> str:
    return json.dumps(str(value or ""))


def _field_lines(fields: list[dict]) -> list[str]:
    lines = []
    for field in fields:
        label = field.get("label") or "field"
        value = field.get("value", "")
        field_type = field.get("type", "text")
        if field_type == "password":
            value = "***"
        lines.append(f"    // {label} ({field_type}): {value}")
    return lines


class AutomationExportService:
    @property
    def project_service(self):
        return get_project_service()

    def export(self, scope_names: list[str], fmt: str = "json") -> tuple[bytes, str, str]:
        if not scope_names:
            raise ValueError("Select at least one test scope to export.")

        fmt = (fmt or "json").lower()
        if fmt not in {"json", "playwright", "cypress"}:
            raise ValueError("Unsupported format. Use json, playwright, or cypress.")

        payloads = []
        for name in scope_names:
            raw = self.project_service.load_project(name)
            data = normalize_project(raw)
            payloads.append(self._build_scope_payload(name, data))

        if fmt == "json":
            content = json.dumps(
                {
                    "format": "data-game-automation/1.0",
                    "exportedAt": datetime.now(timezone.utc).isoformat(),
                    "scopes": payloads,
                },
                indent=2,
                ensure_ascii=False,
            ).encode("utf-8")
            filename = self._filename(scope_names, "json")
            return content, filename, "application/json"

        if len(scope_names) == 1:
            content = self._render_spec(payloads[0], fmt).encode("utf-8")
            ext = "spec.ts" if fmt == "playwright" else "cy.js"
            filename = f"data_game_{_safe_name(scope_names[0])}.{ext}"
            mime = "text/plain"
            return content, filename, mime

        buffer = io.BytesIO()
        ext = "spec.ts" if fmt == "playwright" else "cy.js"
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
            for payload in payloads:
                name = _safe_name(payload["name"])
                archive.writestr(
                    f"{name}.{ext}",
                    self._render_spec(payload, fmt),
                )
        buffer.seek(0)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
        return buffer.read(), f"data_game_automation_{stamp}.zip", "application/zip"

    def _filename(self, scope_names: list[str], ext: str) -> str:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
        if len(scope_names) == 1:
            return f"data_game_{_safe_name(scope_names[0])}_{stamp}.{ext}"
        return f"data_game_automation_{stamp}.{ext}"

    def _build_scope_payload(self, name: str, data: dict) -> dict:
        meta = data.get("meta") or {}
        modules = []
        for slug, label, module_data in resolve_module_items(
            data.get("overview") or {},
            data.get("subProjects") or {},
        ):
            nodes = module_data.get("nodes") or []
            edges = module_data.get("edges") or []
            node_order = (module_data.get("meta") or {}).get("nodeOrder")
            ordered = order_nodes(nodes, edges, node_order)
            steps = []
            for index, node in enumerate(ordered, start=1):
                sections = []
                for section in node.get("sections") or []:
                    sections.append({
                        "title": section.get("title") or "General",
                        "fields": [
                            {
                                "label": field.get("label") or "",
                                "type": field.get("type") or "text",
                                "value": field.get("value", ""),
                            }
                            for field in (section.get("fields") or [])
                        ],
                    })
                steps.append({
                    "id": node.get("id"),
                    "order": index,
                    "label": node.get("label") or "Unnamed",
                    "type": node.get("type") or "feature",
                    "runStatus": node.get("runStatus") or "not_run",
                    "tags": node.get("tags") or [],
                    "notes": node.get("notes") or "",
                    "sections": sections,
                })
            modules.append({
                "slug": slug,
                "label": label,
                "steps": steps,
                "dependencies": [
                    {
                        "from": edge.get("from"),
                        "to": edge.get("to"),
                        "type": edge.get("dependency") or "required",
                    }
                    for edge in edges
                ],
            })

        return {
            "name": name,
            "description": meta.get("description") or "",
            "release": meta.get("release") or "",
            "ciPipelineUrl": meta.get("ciPipelineUrl") or "",
            "modules": modules,
        }

    def _render_spec(self, payload: dict, fmt: str) -> str:
        if fmt == "playwright":
            return self._render_playwright(payload)
        return self._render_cypress(payload)

    def _render_playwright(self, payload: dict) -> str:
        lines = [
            "import { test, expect } from '@playwright/test';",
            "",
            f"test.describe({ _escape_ts(payload['name']) }, () => {{",
        ]
        for module in payload["modules"]:
            lines.append(f"  test.describe({ _escape_ts(module['label']) }, () => {{")
            for step in module["steps"]:
                title = step["label"].replace('"', "'")
                lines.append(f"    test({ _escape_ts(title) }, async ({{ page }}) => {{")
                lines.append(f"      // type: {step['type']} | status: {step['runStatus']}")
                if step.get("notes"):
                    lines.append(f"      // notes: {step['notes']}")
                for section in step["sections"]:
                    lines.append(f"      // [{section['title']}]")
                    lines.extend(_field_lines(section["fields"]))
                lines.append("      // TODO: implement automation from exported test data")
                lines.append("    });")
                lines.append("")
            lines.append("  });")
            lines.append("")
        lines.append("});")
        lines.append("")
        return "\n".join(lines)

    def _render_cypress(self, payload: dict) -> str:
        lines = [
            f"describe({ _escape_js(payload['name']) }, () => {{",
        ]
        for module in payload["modules"]:
            lines.append(f"  describe({ _escape_js(module['label']) }, () => {{")
            for step in module["steps"]:
                title = step["label"].replace('"', "'")
                lines.append(f"    it({ _escape_js(title) }, () => {{")
                lines.append(f"      // type: {step['type']} | status: {step['runStatus']}")
                if step.get("notes"):
                    lines.append(f"      // notes: {step['notes']}")
                for section in step["sections"]:
                    lines.append(f"      // [{section['title']}]")
                    lines.extend(_field_lines(section["fields"]))
                lines.append("      // TODO: implement automation from exported test data")
                lines.append("    });")
                lines.append("")
            lines.append("  });")
            lines.append("")
        lines.append("});")
        lines.append("")
        return "\n".join(lines)
