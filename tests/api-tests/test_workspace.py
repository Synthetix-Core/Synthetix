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


def test_workspace_merge_preserves_folders(client, sample_regression_scope):
    """Merging from another workspace applies sidebar folders even when scopes are unchanged."""
    import uuid

    source = f"merge_folders_{uuid.uuid4().hex[:8]}"
    scope_a = "merge_folder_a"
    scope_b = "merge_folder_b"
    headers = {"X-Data-Game-Profile": source}

    create = client.post("/api/workspace/profiles", json={"name": source})
    assert create.status_code == 200

    try:
        for name in (scope_a, scope_b):
            payload = sample_regression_scope.copy()
            payload["meta"] = {**payload["meta"], "name": name}
            # Identical content on source and default so scopes stay "unchanged"
            assert client.post(
                f"/api/projects/{name}?revive=1",
                json=payload,
                headers=headers,
            ).status_code == 200
            assert client.post(
                f"/api/projects/{name}?revive=1",
                json=payload,
            ).status_code == 200

        layout = {
            "version": 1,
            "tree": [
                {
                    "type": "folder",
                    "id": "f_merge_src",
                    "label": "From main workspace",
                    "scopes": [scope_a, scope_b],
                },
            ],
            "collapsedFolderIds": [],
        }
        assert client.put(
            "/api/workspace/scope-layout",
            json={"layout": layout},
            headers=headers,
        ).status_code == 200

        # Default workspace starts flat (no folders)
        assert client.put(
            "/api/workspace/scope-layout",
            json={
                "layout": {
                    "version": 1,
                    "tree": [
                        {"type": "scope", "name": scope_a},
                        {"type": "scope", "name": scope_b},
                    ],
                    "collapsedFolderIds": [],
                },
            },
        ).status_code == 200

        preview = client.post(
            "/api/workspace/merge/preview",
            json={"sourceProfile": source},
        )
        assert preview.status_code == 200
        preview_data = preview.get_json()
        assert preview_data["status"] == "success"
        assert preview_data.get("folderCount", 0) >= 1
        bundle_id = preview_data["bundleId"]

        # Default review selection leaves unchanged scopes unchecked — folders must still apply
        apply = client.post(
            "/api/export/bundle/apply",
            json={"bundleId": bundle_id, "selectedIds": []},
        )
        assert apply.status_code == 200

        loaded = client.get("/api/workspace/scope-layout")
        assert loaded.status_code == 200
        tree = loaded.get_json()["layout"]["tree"]
        folders = [node for node in tree if node.get("type") == "folder"]
        assert folders
        assert folders[0]["label"] == "From main workspace"
        assert folders[0]["scopes"] == [scope_a, scope_b]
    finally:
        client.delete(f"/api/workspace/profiles/{source}")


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
