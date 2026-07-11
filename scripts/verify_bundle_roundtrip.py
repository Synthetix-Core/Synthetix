"""Team bundle export/import round-trip verification."""

from __future__ import annotations

import json
import os
import sys
import tempfile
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

    print("Team bundle export/import audit\n")

    with tempfile.TemporaryDirectory() as tmp:
        os.environ["QA_GRAPH_DB"] = str(Path(tmp) / "bundle_audit.db")
        os.environ["QA_GRAPH_ATTACHMENTS"] = str(Path(tmp) / "attachments")

        from backend.app_factory import create_app
        from backend.services.bundle_service import BundleExportService, BundleImportService
        from backend.services.project_service import ProjectService

        app = create_app()
        client = app.test_client()
        project_service = ProjectService()
        export_service = BundleExportService()
        import_service = BundleImportService()

        fixture = {
            "meta": {
                "name": "bundle_audit_scope",
                "description": "Bundle round-trip fixture",
                "release": "R1",
            },
            "overview": {
                "nodes": [
                    {
                        "id": "mod-a",
                        "label": "Login_Module",
                        "type": "subproject",
                        "slug": "login",
                        "description": "Login coverage",
                        "x": 10,
                        "y": 20,
                    },
                    {
                        "id": "mod-b",
                        "label": "List_Module",
                        "type": "subproject",
                        "slug": "list",
                        "description": "List coverage",
                        "x": 200,
                        "y": 20,
                    },
                ],
                "edges": [
                    {
                        "id": "ov-manual",
                        "from": "mod-a",
                        "to": "mod-b",
                        "dependency": "parallel",
                    },
                    {
                        "id": "xmod:legacy:should-drop",
                        "from": "mod-a",
                        "to": "mod-b",
                        "dependency": "required",
                    },
                ],
                "groups": [
                    {
                        "id": "ov-grp-1",
                        "title": "Auth area",
                        "color": "#2563eb",
                        "nodeIds": ["mod-a"],
                    },
                ],
                "groupEdges": [
                    {
                        "id": "ov-grp-edge-1",
                        "from": "group:ov-grp-1",
                        "to": "mod-b",
                        "dependency": "parallel",
                    },
                ],
            },
            "subProjects": {
                "login": {
                    "meta": {"label": "Login_Module"},
                    "nodes": [
                        {
                            "id": "step-1",
                            "label": "Open_form",
                            "type": "action",
                            "tags": ["ui"],
                            "notes": "",
                            "sections": [],
                        },
                        {
                            "id": "exit-1",
                            "label": "Go_to_list",
                            "type": "output",
                            "tags": [],
                            "notes": "",
                            "targets": [
                                {"slug": "list", "dependency": "fallback"},
                            ],
                        },
                    ],
                    "edges": [
                        {
                            "id": "dep-1",
                            "from": "step-1",
                            "to": "exit-1",
                            "dependency": "required",
                        },
                    ],
                    "groups": [
                        {
                            "id": "grp-1",
                            "title": "Login flow",
                            "color": "#0d9488",
                            "nodeIds": ["step-1"],
                        },
                    ],
                    "groupEdges": [
                        {
                            "id": "grp-edge-1",
                            "from": "group:grp-1",
                            "to": "exit-1",
                            "dependency": "suggests",
                        },
                    ],
                },
                "list": {
                    "meta": {"label": "List_Module"},
                    "nodes": [
                        {
                            "id": "step-list",
                            "label": "Show_items",
                            "type": "check",
                            "sections": [],
                        },
                    ],
                    "edges": [],
                    "groups": [],
                },
            },
        }

        response = client.post("/api/projects/bundle_audit_scope?revive=1", json=fixture)
        if response.status_code != 200:
            fail(f"fixture save failed: {response.get_json()}")
        ok("fixture scope saved")

        zip_bytes, filename = export_service.export_bundle(["bundle_audit_scope"])
        if not filename.endswith(".zip") or len(zip_bytes) < 500:
            fail(f"bundle export invalid ({filename}, {len(zip_bytes)} bytes)")
        ok(f"team bundle exported ({filename})")

        preview = import_service.preview_bundle(zip_bytes)
        if preview.get("scopeCount") != 1:
            fail(f"preview scope count mismatch: {preview}")
        ok("bundle preview parsed")

        tree = preview.get("scopes") or []
        if not tree:
            fail("preview tree empty")
        scope_node = tree[0]
        if scope_node.get("status") not in {"new", "modified", "unchanged"}:
            fail(f"unexpected scope status: {scope_node}")

        import zipfile
        import io

        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as archive:
            scope_json = json.loads(archive.read("scopes/bundle_audit_scope.json"))
        overview_edges = scope_json.get("overview", {}).get("edges") or []
        if any(str(edge.get("id", "")).startswith("xmod:") for edge in overview_edges):
            fail("synthesized xmod edges should be stripped from bundle export")
        if len(overview_edges) != 1 or overview_edges[0].get("dependency") != "parallel":
            fail(f"overview manual edge mismatch: {overview_edges}")
        overview_groups = scope_json.get("overview", {}).get("groups") or []
        if len(overview_groups) != 1 or overview_groups[0].get("title") != "Auth area":
            fail(f"overview module groups mismatch: {overview_groups}")
        overview_group_edges = scope_json.get("overview", {}).get("groupEdges") or []
        if len(overview_group_edges) != 1 or overview_group_edges[0].get("dependency") != "parallel":
            fail(f"overview groupEdges mismatch: {overview_group_edges}")
        ok("overview keeps manual module links, module groups, and group links")

        exit_node = next(
            (
                node
                for module in scope_json.get("subProjects", {}).values()
                for node in module.get("nodes") or []
                if node.get("id") == "exit-1"
            ),
            None,
        )
        if not exit_node or exit_node.get("type") != "output":
            fail(f"output exit node missing in bundle JSON: {exit_node}")
        targets = exit_node.get("targets") or []
        if len(targets) != 1 or targets[0].get("slug") != "list":
            fail(f"exit targets mismatch: {targets}")
        ok("module exit node targets preserved in bundle JSON")

        bundle_id = preview["bundleId"]
        result = import_service.apply_bundle(bundle_id, ["scope:bundle_audit_scope"])
        if result.get("count") != 1:
            fail(f"bundle apply failed: {result}")
        ok("bundle apply succeeded")

        loaded = project_service.load_project("bundle_audit_scope")
        loaded_edges = loaded.get("overview", {}).get("edges") or []
        if len(loaded_edges) != 1:
            fail(f"loaded overview edges mismatch: {loaded_edges}")
        loaded_overview_groups = loaded.get("overview", {}).get("groups") or []
        if len(loaded_overview_groups) != 1 or loaded_overview_groups[0].get("nodeIds") != ["mod-a"]:
            fail(f"loaded overview groups mismatch: {loaded_overview_groups}")
        loaded_overview_group_edges = loaded.get("overview", {}).get("groupEdges") or []
        if len(loaded_overview_group_edges) != 1 or loaded_overview_group_edges[0].get("to") != "mod-b":
            fail(f"loaded overview groupEdges mismatch: {loaded_overview_group_edges}")

        login = loaded.get("subProjects", {}).get("login", {})
        loaded_exit = next((n for n in login.get("nodes") or [] if n.get("id") == "exit-1"), None)
        if not loaded_exit or loaded_exit.get("type") != "output":
            fail("exit node missing after import")
        if (loaded_exit.get("targets") or [{}])[0].get("dependency") != "fallback":
            fail(f"exit dependency mismatch: {loaded_exit.get('targets')}")
        groups = login.get("groups") or []
        if len(groups) != 1 or groups[0].get("title") != "Login flow":
            fail(f"groups mismatch: {groups}")
        login_group_edges = login.get("groupEdges") or []
        if len(login_group_edges) != 1 or login_group_edges[0].get("dependency") != "suggests":
            fail(f"groupEdges mismatch: {login_group_edges}")
        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as archive:
            login_json = json.loads(archive.read("scopes/bundle_audit_scope.json"))
        exported_group_edges = (
            login_json.get("subProjects", {}).get("login", {}).get("groupEdges") or []
        )
        if len(exported_group_edges) != 1:
            fail(f"groupEdges missing from bundle export: {exported_group_edges}")
        ok("import restored overview module groups, step groups, group links, exit nodes, and overview links")

        preview_again = import_service.preview_bundle(zip_bytes)
        if preview_again.get("summary", {}).get("modified") != 0:
            fail(f"re-import should be unchanged, got: {preview_again.get('summary')}")
        ok("re-import after apply shows unchanged (no false positives)")

    print("\nTeam bundle audit passed.")


if __name__ == "__main__":
    main()
