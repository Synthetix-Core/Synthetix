"""Team bundle export/import API tests."""

from __future__ import annotations

import io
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
