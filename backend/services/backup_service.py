"""SQLite backup helpers — timestamped copies under each workspace data directory."""

from __future__ import annotations

import os
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from backend.profile_context import ProfilePaths

MAX_BACKUPS = 20
MIN_INTERVAL_SECONDS = 30 * 60


def _backup_dir(paths: ProfilePaths) -> Path:
    directory = Path(paths.data_dir) / "backups"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _last_backup_mtime(directory: Path) -> float | None:
    files = sorted(directory.glob("data_game_*.db"), key=lambda item: item.stat().st_mtime, reverse=True)
    if not files:
        return None
    return files[0].stat().st_mtime


def _prune_old(directory: Path, keep: int = MAX_BACKUPS) -> None:
    files = sorted(directory.glob("data_game_*.db"), key=lambda item: item.stat().st_mtime, reverse=True)
    for stale in files[keep:]:
        try:
            stale.unlink()
        except OSError:
            pass


def list_backups(paths: ProfilePaths) -> list[dict]:
    directory = _backup_dir(paths)
    items = []
    for path in sorted(directory.glob("data_game_*.db"), key=lambda item: item.stat().st_mtime, reverse=True):
        stat = path.stat()
        items.append({
            "filename": path.name,
            "size": stat.st_size,
            "createdAt": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
        })
    return items


def create_backup(paths: ProfilePaths, *, force: bool = False) -> str | None:
    source = Path(paths.database_path)
    if not source.is_file():
        return None

    directory = _backup_dir(paths)
    if not force:
        last_mtime = _last_backup_mtime(directory)
        if last_mtime is not None:
            elapsed = datetime.now(timezone.utc).timestamp() - last_mtime
            if elapsed < MIN_INTERVAL_SECONDS:
                return None

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    destination = directory / f"data_game_{stamp}.db"
    shutil.copy2(source, destination)

    try:
        with sqlite3.connect(destination) as conn:
            conn.execute("PRAGMA integrity_check")
    except sqlite3.Error:
        try:
            destination.unlink(missing_ok=True)
        except OSError:
            pass
        return None

    _prune_old(directory)
    return str(destination)


def resolve_backup_path(paths: ProfilePaths, filename: str) -> Path | None:
    safe = os.path.basename(filename)
    if not safe.startswith("data_game_") or not safe.endswith(".db"):
        return None
    path = _backup_dir(paths) / safe
    return path if path.is_file() else None
