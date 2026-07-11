"""Excel export/import round-trip verification."""

from __future__ import annotations

import json
import os
import sys
import tempfile
from copy import deepcopy
from pathlib import Path


def ok(message: str) -> None:
    print(f"  OK  {message}")


def fail(message: str) -> None:
    print(f" FAIL {message}")
    raise SystemExit(1)


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))

    print("Excel export/import audit\n")

    with tempfile.TemporaryDirectory() as tmp:
        os.environ["QA_GRAPH_DB"] = str(Path(tmp) / "excel_audit.db")
        os.environ["QA_GRAPH_ATTACHMENTS"] = str(Path(tmp) / "attachments")

        from backend.app_factory import create_app
        from backend.services.export_service import ExportService
        from backend.services.import_service import ImportService

        app = create_app()
        client = app.test_client()
        export_service = ExportService()
        import_service = ImportService()

        fixture = {
            "meta": {
                "name": "excel_audit_scope",
                "description": "Excel round-trip fixture",
                "release": "R42",
            },
            "overview": {
                "nodes": [
                    {
                        "id": "mod-a",
                        "label": "Checkout_Module",
                        "type": "subproject",
                        "slug": "checkout",
                        "description": "Checkout flow coverage",
                        "tags": ["smoke"],
                        "notes": "Module notes",
                        "x": 10,
                        "y": 20,
                    },
                    {
                        "id": "mod-b",
                        "label": "Payment_Module",
                        "type": "subproject",
                        "slug": "payment",
                        "description": "Payment scenarios",
                        "x": 120,
                        "y": 20,
                    },
                ],
                "edges": [
                    {
                        "id": "ov-edge-1",
                        "from": "mod-a",
                        "to": "mod-b",
                        "dependency": "required",
                    },
                ],
            },
            "subProjects": {
                "checkout": {
                    "meta": {"label": "Checkout_Module"},
                    "nodes": [
                        {
                            "id": "step-1",
                            "label": "Open_cart",
                            "type": "action",
                            "tags": ["ui", "cart"],
                            "notes": "Open cart drawer",
                            "runStatus": "pass",
                            "sections": [
                                {
                                    "id": "sec-nav",
                                    "title": "Navigation",
                                    "fields": [
                                        {
                                            "id": "fld-url",
                                            "label": "URL",
                                            "type": "url",
                                            "value": "/cart",
                                        },
                                        {
                                            "id": "fld-yes",
                                            "label": "Visible",
                                            "type": "yesno",
                                            "value": "yes",
                                        },
                                        {
                                            "id": "fld-coords",
                                            "label": "Button",
                                            "type": "coordinates",
                                            "value": "120,340",
                                        },
                                    ],
                                },
                            ],
                        },
                        {
                            "id": "step-2",
                            "label": "Assert_total",
                            "type": "check",
                            "tags": [],
                            "notes": "",
                            "runStatus": "fail",
                            "sections": [],
                        },
                        {
                            "id": "step-exit",
                            "label": "Go_to_payment",
                            "type": "output",
                            "tags": [],
                            "notes": "",
                            "targets": [
                                {"slug": "payment", "dependency": "parallel"},
                            ],
                        },
                    ],
                    "edges": [
                        {
                            "id": "dep-1",
                            "from": "step-1",
                            "to": "step-2",
                            "dependency": "optional",
                        },
                    ],
                },
                "payment": {
                    "meta": {"label": "Payment_Module"},
                    "nodes": [
                        {
                            "id": "step-pay",
                            "label": "Pay_with_card",
                            "type": "input",
                            "tags": ["payment"],
                            "notes": "Use test card",
                            "sections": [
                                {
                                    "id": "sec-card",
                                    "title": "Card",
                                    "fields": [
                                        {
                                            "id": "fld-card",
                                            "label": "Card number",
                                            "type": "text",
                                            "value": "4111111111111111",
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                    "edges": [],
                },
            },
        }

        response = client.post("/api/projects/excel_audit_scope?revive=1", json=fixture)
        if response.status_code != 200:
            fail(f"fixture save failed: {response.get_json()}")
        ok("fixture scope saved")

        xlsx_bytes, filename = export_service.export_excel(
            ["excel_audit_scope"],
            {
                "includeOverview": True,
                "includeModules": True,
                "includeSteps": True,
                "includeTestData": True,
                "includeDependencies": True,
                "includeTags": True,
                "includeNotes": True,
            },
        )
        if not filename.endswith(".xlsx") or len(xlsx_bytes) < 2000:
            fail(f"export output invalid ({filename}, {len(xlsx_bytes)} bytes)")
        ok(f"excel export produced {filename} ({len(xlsx_bytes)} bytes)")

        from openpyxl import load_workbook

        workbook = load_workbook(
            __import__("io").BytesIO(xlsx_bytes),
            data_only=True,
        )
        sheet_names = [name for name in workbook.sheetnames if not name.startswith("_") and name != "_README"]
        if "excel_audit_scope" not in sheet_names and len(sheet_names) != 1:
            fail(f"unexpected sheets: {workbook.sheetnames}")
        ok("workbook sheets look valid")

        if "_META" not in workbook.sheetnames:
            fail("_META sheet missing from export")
        meta_rows = list(workbook["_META"].iter_rows(min_row=2, values_only=True))
        records = {row[3] for row in meta_rows if row and row[3]}
        for expected in {"scope", "module", "step", "field", "dep", "exit_tgt", "overview_mod"}:
            if expected not in records:
                fail(f"_META missing record type: {expected}")
        ok("_META contains scope, modules, steps, fields, dependencies")

        imported = import_service.import_excel(xlsx_bytes, mode="replace")
        if not imported or imported[0]["name"] != "excel_audit_scope":
            fail(f"import result unexpected: {imported}")
        ok("excel import (replace mode)")

        loaded = export_service.project_service.load_project("excel_audit_scope")
        loaded_norm = json.loads(json.dumps(loaded))

        def step_by_id(data: dict, step_id: str) -> dict | None:
            for module in (data.get("subProjects") or {}).values():
                for step in module.get("nodes") or []:
                    if step.get("id") == step_id:
                        return step
            return None

        step1 = step_by_id(loaded_norm, "step-1")
        if not step1:
            fail("step-1 missing after import")
        if step1.get("label") != "Open_cart":
            fail(f"step label mismatch: {step1.get('label')}")
        if step1.get("tags") != ["ui", "cart"]:
            fail(f"step tags mismatch: {step1.get('tags')}")
        if step1.get("notes") != "Open cart drawer":
            fail(f"step notes mismatch: {step1.get('notes')}")
        ok("step labels, tags, and notes preserved")

        fields = {
            field["label"]: field
            for section in step1.get("sections") or []
            for field in section.get("fields") or []
        }
        if fields.get("URL", {}).get("value") != "/cart":
            fail(f"url field mismatch: {fields.get('URL')}")
        if fields.get("Visible", {}).get("value") != "yes":
            fail(f"yesno field mismatch: {fields.get('Visible')}")
        if fields.get("Button", {}).get("value") != "120,340":
            fail(f"coordinates field mismatch: {fields.get('Button')}")
        ok("test data fields and typed values preserved")

        checkout = loaded_norm["subProjects"]["checkout"]
        if len(checkout.get("edges") or []) != 1:
            fail("module dependency count mismatch")
        if checkout["edges"][0].get("dependency") != "optional":
            fail(f"module dependency type mismatch: {checkout['edges'][0]}")
        ok("module step dependencies preserved")

        exit_step = step_by_id(loaded_norm, "step-exit")
        if not exit_step or exit_step.get("type") != "output":
            fail(f"output exit step missing or wrong type: {exit_step}")
        targets = exit_step.get("targets") or []
        if len(targets) != 1 or targets[0].get("slug") != "payment":
            fail(f"exit targets mismatch: {targets}")
        if targets[0].get("dependency") != "parallel":
            fail(f"exit dependency mismatch: {targets[0]}")
        ok("module exit node targets preserved")

        overview_nodes = loaded_norm["overview"]["nodes"]
        mod_a = next((node for node in overview_nodes if node.get("id") == "mod-a"), None)
        if not mod_a or mod_a.get("description") != "Checkout flow coverage":
            fail(f"overview module description mismatch: {mod_a}")
        if mod_a.get("tags") != ["smoke"]:
            fail(f"overview module tags mismatch: {mod_a}")
        ok("overview module description and tags preserved")

        overview_edges = loaded_norm["overview"]["edges"]
        if len(overview_edges) != 1 or overview_edges[0].get("dependency") != "required":
            fail(f"overview dependency mismatch: {overview_edges}")
        ok("overview dependencies preserved")

        partial_bytes, _ = export_service.export_excel(
            ["excel_audit_scope"],
            {
                "includeOverview": True,
                "includeModules": True,
                "includeSteps": True,
                "includeTestData": False,
                "includeDependencies": False,
                "includeTags": False,
                "includeNotes": False,
            },
        )
        partial_loaded = import_service.import_excel(partial_bytes, mode="replace")
        if not partial_loaded:
            fail("partial export import failed")
        partial_step = step_by_id(export_service.project_service.load_project("excel_audit_scope"), "step-1")
        if partial_step and partial_step.get("tags"):
            fail("tags should be empty when excluded from export options")
        ok("export options (exclude tags/notes/test data/deps) do not break import")

        response = client.post(
            "/api/export/excel/import",
            data={"file": (__import__("io").BytesIO(xlsx_bytes), "audit.xlsx"), "mode": "replace"},
            content_type="multipart/form-data",
        )
        if response.status_code != 200:
            fail(f"HTTP import endpoint failed: {response.get_json()}")
        ok("HTTP /api/export/excel/import endpoint")

        print("\nExcel audit passed.")


if __name__ == "__main__":
    main()
