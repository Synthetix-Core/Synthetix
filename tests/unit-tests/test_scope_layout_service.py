"""Scope layout service tests."""

from __future__ import annotations

from backend.profile_context import ProfilePaths
from backend.services.scope_layout_service import (
    ScopeLayoutService,
    merge_bundle_layout,
    new_folder_id,
    normalize_layout,
    strip_scopes_from_layout,
)


def _paths(tmp_path):
    data_dir = tmp_path / "data"
    data_dir.mkdir(exist_ok=True)
    return ProfilePaths(
        profile="default",
        data_dir=str(data_dir),
        database_path=str(data_dir / "data_game.db"),
        attachments_dir=str(data_dir / "attachments"),
        projects_dir=str(data_dir / "projects"),
        bundle_staging_dir=str(data_dir / "bundle-staging"),
    )


def test_normalize_layout_adds_missing_scopes():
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


def test_normalize_layout_skips_invalid_nodes_and_blank_labels():
    layout = {
        "tree": [
            "bad",
            {"type": "folder", "id": "", "label": "X", "scopes": ["a"]},
            {"type": "folder", "id": "f1", "label": "   ", "scopes": ["a", 12, "a"]},
            {"type": "folder", "id": "f2", "label": "Bad scopes", "scopes": "nope"},
            {"type": "scope", "name": 3},
            {"type": "scope", "name": "ghost"},
        ],
        "collapsedFolderIds": ["f1"],
    }
    normalized = normalize_layout(layout, ["a"])
    assert normalized["tree"][0]["label"] == "Folder"
    assert normalized["tree"][0]["scopes"] == ["a"]
    assert any(node.get("id") == "f2" and node.get("scopes") == [] for node in normalized["tree"])


def test_scope_layout_service_roundtrip(tmp_path):
    service = ScopeLayoutService(_paths(tmp_path))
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


def test_scope_layout_service_handles_missing_and_corrupt_files(tmp_path):
    paths = _paths(tmp_path)
    service = ScopeLayoutService(paths)
    empty = service.load_layout(["only"])
    assert empty["tree"] == [{"type": "scope", "name": "only"}]

    layout_file = tmp_path / "data" / ".scope-layout.json"
    layout_file.write_text("{not-json", encoding="utf-8")
    recovered = service.load_layout(["only"])
    assert recovered["tree"][0]["name"] == "only"

    layout_file.write_text("[]", encoding="utf-8")
    recovered_list = service.load_layout(["only"])
    assert recovered_list["tree"][0]["name"] == "only"


def test_strip_scopes_from_layout_drops_empty_folders():
    layout = {
        "tree": [
            {"type": "folder", "id": "f1", "label": "Keep", "scopes": ["a", "b"]},
            {"type": "folder", "id": "f2", "label": "Drop", "scopes": ["b"]},
            {"type": "scope", "name": "c"},
            "bad",
        ],
        "collapsedFolderIds": ["f1", "f2"],
    }
    stripped = strip_scopes_from_layout(layout, {"b"})
    assert stripped["tree"][0]["id"] == "f1"
    assert stripped["tree"][0]["scopes"] == ["a"]
    assert stripped["tree"][1]["name"] == "c"
    assert stripped["collapsedFolderIds"] == ["f1"]


def test_merge_bundle_layout_replaces_applied_scopes():
    existing = normalize_layout(
        {
            "tree": [
                {"type": "folder", "id": "f_old", "label": "Old", "scopes": ["alpha"]},
                {"type": "scope", "name": "gamma"},
            ],
            "collapsedFolderIds": ["f_old"],
        },
        ["alpha", "beta", "gamma"],
    )
    imported = normalize_layout(
        {
            "tree": [
                {"type": "folder", "id": "f_new", "label": "Sprint", "scopes": ["alpha", "beta"]},
            ],
            "collapsedFolderIds": ["f_new"],
        },
        ["alpha", "beta"],
    )
    merged = merge_bundle_layout(existing, imported, ["alpha", "beta"], ["alpha", "beta", "gamma"])
    assert merged["tree"][0]["type"] == "folder"
    assert merged["tree"][0]["id"] == "f_new"
    assert merged["tree"][0]["scopes"] == ["alpha", "beta"]
    assert merged["tree"][-1]["name"] == "gamma"
    assert "f_new" in merged["collapsedFolderIds"]
    assert not any(
        node.get("type") == "folder" and node.get("id") == "f_old"
        for node in merged["tree"]
    )


def test_merge_bundle_layout_without_imported_tree():
    existing = normalize_layout(
        {"tree": [{"type": "scope", "name": "alpha"}, {"type": "scope", "name": "beta"}]},
        ["alpha", "beta"],
    )
    merged = merge_bundle_layout(existing, {"tree": []}, ["alpha"], ["alpha", "beta"])
    names = [node.get("name") for node in merged["tree"] if node.get("type") == "scope"]
    assert "beta" in names
    assert "alpha" in names


def test_new_folder_id_format():
    folder_id = new_folder_id()
    assert folder_id.startswith("f_")
    assert len(folder_id) > 3
