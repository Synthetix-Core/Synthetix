"""Bundle path-safety and scope-layout export unit tests."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

import pytest

from backend.profile_context import ProfilePaths
from backend.services.bundle_service import (
    BundleExportService,
    BundleImportService,
    _is_safe_bundle_id,
    _resolve_under,
    _safe_entry_name,
    _safe_extract_zip,
)
from backend.services.scope_layout_service import ScopeLayoutService

pytestmark = pytest.mark.unit


def test_safe_entry_name_rejects_traversal():
    assert _safe_entry_name("../etc/passwd") is None
    assert _safe_entry_name("scopes/a.json") is None
    assert _safe_entry_name("..") is None
    assert _safe_entry_name("") is None
    assert _safe_entry_name(None) is None  # type: ignore[arg-type]
    assert _safe_entry_name("bad name.png") is None
    assert _safe_entry_name("good_scope.json") == "good_scope.json"
    assert _safe_entry_name("img-1.png") == "img-1.png"
    assert _safe_entry_name("./trick") is None


def test_is_safe_bundle_id():
    assert _is_safe_bundle_id("a" * 32) is True
    assert _is_safe_bundle_id("deadbeef" * 4) is True
    assert _is_safe_bundle_id("../escape") is False
    assert _is_safe_bundle_id("abc") is False
    assert _is_safe_bundle_id("") is False


def test_resolve_under_blocks_escape(tmp_path: Path):
    root = tmp_path / "root"
    root.mkdir()
    nested = _resolve_under(str(root), "child", "file.json")
    assert nested.startswith(str(root.resolve()))
    with pytest.raises(ValueError):
        _resolve_under(str(root), "..", "outside.txt")


def test_safe_extract_rejects_zip_slip(tmp_path: Path):
    dest = tmp_path / "out"
    dest.mkdir()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("../evil.txt", "nope")
    buffer.seek(0)
    with zipfile.ZipFile(buffer) as archive:
        with pytest.raises(ValueError, match="Unsafe path"):
            _safe_extract_zip(archive, str(dest))
    assert not (tmp_path / "evil.txt").exists()

    buffer2 = io.BytesIO()
    with zipfile.ZipFile(buffer2, "w") as archive:
        archive.writestr("scopes/../../escape.txt", "nope")
    buffer2.seek(0)
    with zipfile.ZipFile(buffer2) as archive:
        with pytest.raises(ValueError, match="Unsafe path"):
            _safe_extract_zip(archive, str(dest))


def test_safe_extract_allows_nested_members(tmp_path: Path):
    dest = tmp_path / "out"
    dest.mkdir()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("scopes/demo.json", '{"ok":true}')
        archive.writestr("attachments/", "")
    buffer.seek(0)
    with zipfile.ZipFile(buffer) as archive:
        _safe_extract_zip(archive, str(dest))
    assert (dest / "scopes" / "demo.json").is_file()


def test_bundle_export_includes_scope_layout(tmp_path: Path, monkeypatch, sample_regression_scope):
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
    (data_dir / "attachments").mkdir()
    (data_dir / "bundle-staging").mkdir()

    from backend.db.database import Database
    from backend.services.project_service import ProjectService
    import backend.services.bundle_service as bundle_module

    db = Database(paths)
    projects = ProjectService(database=db, paths=paths)
    payload = sample_regression_scope.copy()
    payload["meta"] = {**payload["meta"], "name": "layout_scope"}
    projects.save_project("layout_scope", payload, revive_deleted=True)

    layout_service = ScopeLayoutService(paths)
    layout_service.save_layout(
        {
            "tree": [{
                "type": "folder",
                "id": "f_team",
                "label": "Team folder",
                "scopes": ["layout_scope"],
            }],
            "collapsedFolderIds": [],
        },
        ["layout_scope"],
    )

    monkeypatch.setattr(bundle_module, "get_profile_paths", lambda: paths)
    monkeypatch.setattr(bundle_module, "get_project_service", lambda: projects)

    class _Attachments:
        def resolve_path(self, _name: str):
            return None

    monkeypatch.setattr(bundle_module, "get_attachment_service", lambda: _Attachments())

    export_service = BundleExportService()
    zip_bytes, filename = export_service.export_bundle(["layout_scope"])
    assert filename.endswith(".zip")
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as archive:
        assert "scope-layout.json" in archive.namelist()
        layout = json.loads(archive.read("scope-layout.json"))
        folders = [node for node in layout["tree"] if node.get("type") == "folder"]
        assert folders
        assert folders[0]["label"] == "Team folder"
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["scopeLayout"] is True
        assert manifest["folderCount"] == 1


def test_bundle_import_rejects_invalid_session_id(tmp_path: Path, monkeypatch):
    paths = ProfilePaths(
        profile="default",
        data_dir=str(tmp_path),
        database_path=str(tmp_path / "data_game.db"),
        attachments_dir=str(tmp_path / "attachments"),
        projects_dir=str(tmp_path / "projects"),
        bundle_staging_dir=str(tmp_path / "bundle-staging"),
    )
    (tmp_path / "bundle-staging").mkdir()
    import backend.services.bundle_service as bundle_module
    monkeypatch.setattr(bundle_module, "get_profile_paths", lambda: paths)

    service = BundleImportService()
    with pytest.raises(ValueError, match="Invalid team bundle session id"):
        service._bundle_root("../escape")
