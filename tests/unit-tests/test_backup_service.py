"""Backup service unit tests (pagination + date filter)."""

from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from backend.profile_context import ProfilePaths
from backend.services.backup_service import (
    create_backup,
    list_backups,
    list_backups_page,
    resolve_backup_path,
)

pytestmark = pytest.mark.unit


def _paths(tmp_path: Path) -> ProfilePaths:
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    db_path = data_dir / "data_game.db"
    with sqlite3.connect(db_path) as conn:
        conn.execute("CREATE TABLE t (id INTEGER)")
        conn.commit()
    return ProfilePaths(
        profile="default",
        data_dir=str(data_dir),
        database_path=str(db_path),
        attachments_dir=str(data_dir / "attachments"),
        projects_dir=str(data_dir / "projects"),
        bundle_staging_dir=str(data_dir / "bundle-staging"),
    )


def test_create_backup_missing_db_returns_none(tmp_path: Path):
    paths = ProfilePaths(
        profile="default",
        data_dir=str(tmp_path / "empty"),
        database_path=str(tmp_path / "empty" / "missing.db"),
        attachments_dir=str(tmp_path / "empty" / "attachments"),
        projects_dir=str(tmp_path / "empty" / "projects"),
        bundle_staging_dir=str(tmp_path / "empty" / "bundle-staging"),
    )
    assert create_backup(paths, force=True) is None


def test_create_and_list_backups(tmp_path: Path):
    paths = _paths(tmp_path)
    created = create_backup(paths, force=True)
    assert created
    items = list_backups(paths)
    assert len(items) == 1
    assert items[0]["filename"].startswith("data_game_")
    assert resolve_backup_path(paths, items[0]["filename"]) is not None
    assert resolve_backup_path(paths, "../escape.db") is None
    assert resolve_backup_path(paths, "other.db") is None


def test_prune_old_backups(tmp_path: Path, monkeypatch):
    from backend.services import backup_service as module

    paths = _paths(tmp_path)
    backup_dir = Path(paths.data_dir) / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    for index in range(3):
        (backup_dir / f"data_game_2026010{index}_120000.db").write_bytes(b"x")
    monkeypatch.setattr(module, "MAX_BACKUPS", 1)
    module._prune_old(backup_dir, keep=1)
    remaining = list(backup_dir.glob("data_game_*.db"))
    assert len(remaining) == 1


def test_parse_filter_date_and_range_edges(tmp_path: Path):
    from backend.services.backup_service import _filter_backups_by_date, _parse_filter_date

    assert _parse_filter_date("") is None
    assert _parse_filter_date("not-a-date") is None
    assert _parse_filter_date("2026-07-15T12:00:00Z") is not None

    items = [
        {"createdAt": "2026-07-10T10:00:00+00:00", "filename": "a"},
        {"createdAt": "2026-07-12T10:00:00+00:00", "filename": "b"},
        {"createdAt": "bad", "filename": "c"},
    ]
    filtered = _filter_backups_by_date(items, date_from="2026-07-11", date_to="2026-07-12")
    assert [item["filename"] for item in filtered] == ["b"]

    paths = _paths(tmp_path)
    page = list_backups_page(paths, page=99, page_size=5)
    assert page["pagination"]["page"] == 1


def test_create_backup_integrity_failure(tmp_path: Path, monkeypatch):
    from backend.services import backup_service as module

    paths = _paths(tmp_path)

    def _boom(*_args, **_kwargs):
        raise sqlite3.Error("corrupt")

    monkeypatch.setattr(module.sqlite3, "connect", _boom)
    assert create_backup(paths, force=True) is None


def test_list_backups_page_filters_and_paginates(tmp_path: Path):
    paths = _paths(tmp_path)
    backup_dir = Path(paths.data_dir) / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)

    now = datetime.now(timezone.utc)
    for index in range(7):
        stamp = (now - timedelta(days=index)).strftime("%Y%m%d_%H%M%S")
        path = backup_dir / f"data_game_{stamp}.db"
        path.write_bytes(b"sqlite")
        # Keep mtime roughly aligned with stamp day
        ts = (now - timedelta(days=index)).timestamp()
        import os
        os.utime(path, (ts, ts))

    page = list_backups_page(paths, page=1, page_size=5)
    assert page["pagination"]["pageSize"] == 5
    assert len(page["backups"]) == 5
    assert page["pagination"]["total"] == 7
    assert page["pagination"]["totalPages"] == 2

    day = now.date().isoformat()
    filtered = list_backups_page(paths, page=1, page_size=10, on_date=day)
    assert filtered["pagination"]["total"] >= 1

    ranged = list_backups_page(
        paths,
        page=1,
        page_size=10,
        date_from=(now - timedelta(days=2)).date().isoformat(),
        date_to=now.date().isoformat(),
    )
    assert ranged["pagination"]["total"] >= 1

    empty_day = list_backups_page(paths, on_date="1999-01-01")
    assert empty_day["pagination"]["total"] == 0
    assert empty_day["pagination"]["totalPages"] == 0
