"""Workspace profile API tests."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.api


def test_list_workspaces(client):
    response = client.get("/api/workspace/profiles")
    assert response.status_code == 200
    data = response.get_json()
    assert data["active"] == "default"
    assert any(profile["name"] == "default" for profile in data["profiles"])


def test_create_and_delete_workspace(client):
    import uuid

    name = f"ci_{uuid.uuid4().hex[:8]}"
    create = client.post("/api/workspace/profiles", json={"name": name})
    assert create.status_code == 200
    assert create.get_json()["profile"]["name"] == name

    delete = client.delete(f"/api/workspace/profiles/{name}")
    assert delete.status_code == 200
    assert delete.get_json()["deleted"] == name


def test_cannot_delete_default_workspace(client):
    response = client.delete("/api/workspace/profiles/default")
    assert response.status_code == 400


def test_workspace_merge_preview_requires_different_source(client):
    client.post("/api/workspace/profiles", json={"name": "merge_source"})
    try:
        response = client.post(
            "/api/workspace/merge/preview",
            json={"sourceProfile": "default"},
        )
        assert response.status_code == 400
        assert "different" in response.get_json()["message"].lower()
    finally:
        client.delete("/api/workspace/profiles/merge_source")


def test_scope_layout_get_and_save(client, sample_regression_scope):
    client.post("/api/projects/verify_regression?revive=1", json=sample_regression_scope)

    empty = client.get("/api/workspace/scope-layout")
    assert empty.status_code == 200
    layout = empty.get_json()["layout"]
    assert any(node.get("name") == "verify_regression" for node in layout["tree"])

    save = client.put(
        "/api/workspace/scope-layout",
        json={
            "layout": {
                "tree": [
                    {
                        "type": "folder",
                        "id": "f_test",
                        "label": "Regression",
                        "scopes": ["verify_regression"],
                    }
                ],
                "collapsedFolderIds": ["f_test"],
            }
        },
    )
    assert save.status_code == 200
    saved = save.get_json()["layout"]
    assert saved["tree"][0]["type"] == "folder"
    assert saved["tree"][0]["scopes"] == ["verify_regression"]
    assert saved["collapsedFolderIds"] == ["f_test"]
