"""Smoke verification for Synthetix Platform API and export services."""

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

    print("Synthetix Platform verification\n")

    with tempfile.TemporaryDirectory() as tmp:
        os.environ["QA_GRAPH_DB"] = str(Path(tmp) / "verify.db")

        from backend.app_factory import create_app
        from backend.services.automation_export_service import AutomationExportService

        app = create_app()
        client = app.test_client()
        automation = AutomationExportService()

        response = client.get("/")
        if response.status_code != 200:
            fail(f"GET / returned {response.status_code}")
        ok("index.html served")

        response = client.get("/vendor/vis-network/vis-network.min.js")
        if response.status_code != 200:
            fail(f"vis-network vendor missing ({response.status_code})")
        ok("vis-network vendor served locally")

        response = client.get("/vendor/lucide/lucide.min.css")
        if response.status_code != 200:
            fail(f"lucide vendor missing ({response.status_code})")
        ok("lucide icons served locally")

        regression = {
            "meta": {
                "name": "verify_regression",
                "description": "Regression template test",
                "release": "release_v1",
                "ciPipelineUrl": "https://pipeline.local/job/test",
                "changelog": [{
                    "id": "c1",
                    "at": "2026-06-06T10:00:00Z",
                    "release": "release_v1",
                    "text": "Initial regression scope",
                    "author": "verify",
                }],
            },
            "overview": {
                "nodes": [{
                    "id": "m1",
                    "label": "Module_A",
                    "type": "subproject",
                    "slug": "module_a",
                    "x": 0,
                    "y": 0,
                }],
                "edges": [],
            },
            "subProjects": {
                "module_a": {
                    "meta": {"label": "Module_A"},
                    "nodes": [{
                        "id": "s1",
                        "label": "Step_1",
                        "type": "action",
                        "runStatus": "pass",
                        "sections": [{
                            "id": "sec1",
                            "title": "Nav",
                            "fields": [{
                                "id": "f1",
                                "label": "URL",
                                "type": "url",
                                "value": "/login",
                            }],
                        }],
                    }],
                    "edges": [],
                },
            },
        }

        response = client.post(
            "/api/projects/verify_regression?revive=1",
            json=regression,
        )
        if response.status_code != 200:
            fail(f"create scope failed: {response.get_json()}")
        ok("scope saved via API")

        response = client.get("/api/projects/verify_regression")
        loaded = response.get_json()
        if loaded.get("meta", {}).get("release") != "release_v1":
            fail("release meta not persisted")
        if not loaded.get("meta", {}).get("changelog"):
            fail("changelog meta not persisted")
        ok("scope meta (release, changelog) round-trip")

        response = client.get("/api/projects")
        names = [p["name"] for p in response.get_json()]
        if "verify_regression" not in names:
            fail("scope not listed")
        ok("project list includes scope")

        response = client.post(
            "/api/export/excel",
            json={"scopes": ["verify_regression"], "options": {"includeSteps": True}},
        )
        if response.status_code != 200:
            fail(f"excel export failed ({response.status_code})")
        if len(response.data) < 1000:
            fail("excel export payload too small")
        ok("excel export")

        for fmt, min_size in [("json", 200), ("playwright", 100), ("cypress", 100)]:
            response = client.post(
                "/api/export/automation",
                json={"scopes": ["verify_regression"], "format": fmt},
            )
            if response.status_code != 200:
                fail(f"{fmt} automation export failed ({response.status_code})")
            if len(response.data) < min_size:
                fail(f"{fmt} automation export payload too small")
            if fmt == "json":
                payload = json.loads(response.data.decode("utf-8"))
                if payload.get("format") != "data-game-automation/1.0":
                    fail("automation JSON format header missing")
                steps = payload["scopes"][0]["modules"][0]["steps"]
                if steps[0]["label"] != "Step_1":
                    fail("automation JSON step label mismatch")
            ok(f"automation export ({fmt})")

        content, filename, mime = automation.export(["verify_regression"], "json")
        if not filename.endswith(".json"):
            fail(f"unexpected json filename: {filename}")
        ok(f"automation service filename ({filename})")

        print("\nAll checks passed.")


if __name__ == "__main__":
    main()
