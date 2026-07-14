"""Scope layout service tests."""

from __future__ import annotations

from backend.services.scope_layout_service import (
    ScopeLayoutService,
    merge_bundle_layout,
    normalize_layout,
)


def test_normalize_layout_adds_missing_scopes(tmp_path):
    layout = {
        "tree": [
            {"type": "folder", "id": "f1", "label": "Release", "scopes": ["alpha"]},
            {"type": "scope", "name": "beta"},
        ],
        "collapsedFolderIds": ["f1", "missing"],
    }
    normalized = normalize_layout(layout, ["alpha", "beta", "gamma"])
    assert [node["type"] for node in normalized["tree"]] == ["folder", "scope", "scope"]
    assert normalized["tree"][0]["scopes"] == ["alpha"]
    assert normalized["tree"][1]["name"] == "beta"
    assert normalized["tree"][2]["name"] == "gamma"
    assert normalized["collapsedFolderIds"] == ["f1"]


def test_scope_layout_service_roundtrip(tmp_path, monkeypatch):
    from backend.profile_context import ProfilePaths

    data_dir = tmp_path / "data"
    data_dir.mkdir()
    paths = ProfilePaths(
        profile="default",
        data_dir=str(data_dir),
        database_path=str(data_dir / "data_game.db"),
        attachments_dir=str(data_dir / "attachments"),
        projects_dir=str(data_dir / "projects"),
        bundle_staging_dir=str(data_dir / "bundle-staging"),
    )
    service = ScopeLayoutService(paths)
    saved = service.save_layout(
        {
            "tree": [
                {"type": "folder", "id": "f1", "label": "Sprint", "scopes": ["one"]},
                {"type": "scope", "name": "two"},
            ]
        },
        ["one", "two"],
    )
    loaded = service.load_layout(["one", "two"])
    assert loaded == saved


def test_merge_bundle_layout_replaces_applied_scopes():
    existing = normalize_layout(
        {
            "tree": [
                {"type": "folder", "id": "f_old", "label": "Old", "scopes": ["alpha"]},
                {"type": "scope", "name": "gamma"},
            ],
        },
        ["alpha", "beta", "gamma"],
    )
    imported = normalize_layout(
        {
            "tree": [
                {"type": "folder", "id": "f_new", "label": "Sprint", "scopes": ["alpha", "beta"]},
            ],
        },
        ["alpha", "beta"],
    )
    merged = merge_bundle_layout(existing, imported, ["alpha", "beta"], ["alpha", "beta", "gamma"])
    assert merged["tree"][0]["type"] == "folder"
    assert merged["tree"][0]["id"] == "f_new"
    assert merged["tree"][0]["scopes"] == ["alpha", "beta"]
    assert merged["tree"][-1]["name"] == "gamma"
    assert not any(
        node.get("type") == "folder" and node.get("id") == "f_old"
        for node in merged["tree"]
    )
