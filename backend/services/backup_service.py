"""SQLite backup helpers — timestamped copies under each workspace data directory."""

from __future__ import annotations

import os
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from backend.profile_context import ProfilePaths

MAX_BACKUPS = 500
MIN_INTERVAL_SECONDS = 30 * 60
DEFAULT_PAGE_SIZE = 5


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


def _parse_filter_date(value: str | None) -> datetime | None:
    raw = (value or "").strip()
    if not raw:
        return None
    try:
        if len(raw) == 10:
            parsed = datetime.strptime(raw, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            return parsed
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None


def _filter_backups_by_date(
    items: list[dict],
    *,
    on_date: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
) -> list[dict]:
    day = _parse_filter_date(on_date)
    start = _parse_filter_date(date_from)
    end = _parse_filter_date(date_to)

    if day and not start and not end:
        day_key = day.date().isoformat()
        return [
            item for item in items
            if item.get("createdAt", "")[:10] == day_key
        ]

    if not start and not end:
        return items

    filtered = []
    for item in items:
        created = _parse_filter_date(item.get("createdAt"))
        if not created:
            continue
        if start and created.date() < start.date():
            continue
        if end and created.date() > end.date():
            continue
        filtered.append(item)
    return filtered


def list_backups_page(
    paths: ProfilePaths,
    *,
    page: int = 1,
    page_size: int = DEFAULT_PAGE_SIZE,
    on_date: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
) -> dict:
    page = max(1, int(page or 1))
    page_size = max(1, min(100, int(page_size or DEFAULT_PAGE_SIZE)))

    filtered = _filter_backups_by_date(
        list_backups(paths),
        on_date=on_date,
        date_from=date_from,
        date_to=date_to,
    )
    total = len(filtered)
    total_pages = max(1, (total + page_size - 1) // page_size) if total else 1
    if page > total_pages:
        page = total_pages

    start = (page - 1) * page_size
    items = filtered[start:start + page_size]

    return {
        "backups": items,
        "pagination": {
            "page": page,
            "pageSize": page_size,
            "total": total,
            "totalPages": total_pages if total else 0,
        },
    }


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
