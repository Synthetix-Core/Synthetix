"""Request-scoped service factories (workspace profile aware)."""

from __future__ import annotations

from flask import g, has_request_context, request

from backend.db.database import Database
from backend.profile_context import (
    PROFILE_HEADER,
    ProfilePaths,
    build_profile_paths,
    ensure_profile_dirs,
    resolve_profile_name,
)
from backend.services.attachment_service import AttachmentService
from backend.services.project_service import ProjectService

_database_cache: dict[str, Database] = {}
_attachment_cache: dict[str, AttachmentService] = {}


def get_active_profile_name() -> str:
    if has_request_context():
        cached = getattr(g, "data_game_profile", None)
        if cached:
            return cached
        header = request.headers.get(PROFILE_HEADER, "")
        profile = resolve_profile_name(header)
        g.data_game_profile = profile
        return profile

    return resolve_profile_name(None)


def get_profile_paths() -> ProfilePaths:
    if has_request_context():
        cached = getattr(g, "data_game_paths", None)
        if cached:
            return cached
        paths = build_profile_paths(get_active_profile_name())
        ensure_profile_dirs(paths)
        g.data_game_paths = paths
        return paths

    paths = build_profile_paths(resolve_profile_name(None))
    ensure_profile_dirs(paths)
    return paths


def get_database() -> Database:
    paths = get_profile_paths()
    if paths.profile not in _database_cache:
        _database_cache[paths.profile] = Database(paths)
    return _database_cache[paths.profile]


def get_attachment_service() -> AttachmentService:
    paths = get_profile_paths()
    if paths.profile not in _attachment_cache:
        _attachment_cache[paths.profile] = AttachmentService(paths.attachments_dir)
    return _attachment_cache[paths.profile]


def get_project_service() -> ProjectService:
    return ProjectService(database=get_database(), paths=get_profile_paths())


def clear_profile_cache(profile: str) -> None:
    normalized = profile.strip() if profile else "default"
    _database_cache.pop(normalized, None)
    _attachment_cache.pop(normalized, None)
