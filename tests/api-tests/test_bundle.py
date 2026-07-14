"""Team bundle export/import API tests."""

from __future__ import annotations

import io
import json
import zipfile

import pytest

pytestmark = pytest.mark.api


@pytest.fixture
def bundle_scope(client, sample_regression_scope):
    payload = sample_regression_scope.copy()
    payload["meta"] = {**payload["meta"], "name": "bundle_api_scope"}
    client.post("/api/projects/bundle_api_scope?revive=1", json=payload)
    return "bundle_api_scope"


def test_bundle_export_import_roundtrip(client, bundle_scope):
    export = client.post("/api/export/bundle", json={"scopes": [bundle_scope]})
    assert export.status_code == 200
    assert export.mimetype == "application/zip"

    zip_bytes = export.data
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as archive:
        assert "manifest.json" in archive.namelist()
        assert f"scopes/{bundle_scope}.json" in archive.namelist()
        assert "scope-layout.json" in archive.namelist()
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest.get("scopeLayout") is True

    preview = client.post(
        "/api/export/bundle/preview",
        data={"file": (io.BytesIO(zip_bytes), "bundle.zip")},
        content_type="multipart/form-data",
    )
    assert preview.status_code == 200
    preview_data = preview.get_json()
    assert preview_data["status"] == "success"
    assert preview_data["bundleId"]

    apply = client.post(
        "/api/export/bundle/apply",
        json={
            "bundleId": preview_data["bundleId"],
            "selectedIds": [f"scope:{bundle_scope}"],
        },
    )
    assert apply.status_code == 200
    assert apply.get_json()["count"] >= 1


def test_bundle_export_import_preserves_folders(client, sample_regression_scope):
    scope_a = "bundle_folder_a"
    scope_b = "bundle_folder_b"
    for name in (scope_a, scope_b):
        payload = sample_regression_scope.copy()
        payload["meta"] = {**payload["meta"], "name": name}
        client.post(f"/api/projects/{name}?revive=1", json=payload)

    layout = {
        "version": 1,
        "tree": [
            {
                "type": "folder",
                "id": "f_export_test",
                "label": "Release QA",
                "scopes": [scope_a, scope_b],
            },
        ],
        "collapsedFolderIds": [],
    }
    save_layout = client.put("/api/workspace/scope-layout", json={"layout": layout})
    assert save_layout.status_code == 200

    export = client.post("/api/export/bundle", json={"scopes": [scope_a, scope_b]})
    assert export.status_code == 200

    client.put(
        "/api/workspace/scope-layout",
        json={
            "layout": {
                "version": 1,
                "tree": [{"type": "scope", "name": scope_a}, {"type": "scope", "name": scope_b}],
                "collapsedFolderIds": [],
            },
        },
    )

    zip_bytes = export.data
    preview = client.post(
        "/api/export/bundle/preview",
        data={"file": (io.BytesIO(zip_bytes), "bundle.zip")},
        content_type="multipart/form-data",
    )
    preview_data = preview.get_json()
    assert preview_data["status"] == "success"

    apply = client.post(
        "/api/export/bundle/apply",
        json={
            "bundleId": preview_data["bundleId"],
            "selectedIds": [f"scope:{scope_a}", f"scope:{scope_b}"],
        },
    )
    assert apply.status_code == 200

    loaded = client.get("/api/workspace/scope-layout")
    assert loaded.status_code == 200
    tree = loaded.get_json()["layout"]["tree"]
    folders = [node for node in tree if node.get("type") == "folder"]
    assert folders
    assert folders[0]["label"] == "Release QA"
    assert folders[0]["scopes"] == [scope_a, scope_b]
