"""Workspace profile resolution — isolated data directories per QA / team member."""

from __future__ import annotations

import os
import re
import shutil
from dataclasses import dataclass

from backend.config import BASE_DIR, ROOT_DATA_DIR

PROFILE_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,32}$")
PROFILE_HEADER = "X-Data-Game-Profile"
EDIT_VERIFIED_QUERY = "editVerified"

_DEFAULT_PROFILE = "default"


@dataclass(frozen=True)
class ProfilePaths:
    profile: str
    data_dir: str
    database_path: str
    attachments_dir: str
    projects_dir: str
    bundle_staging_dir: str


def normalize_profile_name(raw: str | None) -> str:
    value = (raw or "").strip()
    if not value or value == _DEFAULT_PROFILE:
        return _DEFAULT_PROFILE
    if PROFILE_PATTERN.match(value):
        return value
    return _DEFAULT_PROFILE


def _fixed_data_dir_from_env() -> str | None:
    custom = (os.environ.get("QA_GRAPH_DATA_DIR") or "").strip()
    if custom:
        return os.path.abspath(custom)
    custom_db = (os.environ.get("QA_GRAPH_DB") or "").strip()
    if custom_db:
        return os.path.abspath(os.path.dirname(custom_db))
    return None


def resolve_profile_name(header_value: str | None = None) -> str:
    fixed_dir = _fixed_data_dir_from_env()
    if fixed_dir:
        return _DEFAULT_PROFILE

    env_profile = normalize_profile_name(os.environ.get("QA_GRAPH_PROFILE"))
    if env_profile != _DEFAULT_PROFILE:
        return env_profile

    if header_value is not None:
        return normalize_profile_name(header_value)

    return _DEFAULT_PROFILE


def build_profile_paths(profile: str) -> ProfilePaths:
    fixed_dir = _fixed_data_dir_from_env()
    if fixed_dir:
        data_dir = fixed_dir
        profile = _DEFAULT_PROFILE
    elif profile == _DEFAULT_PROFILE:
        data_dir = ROOT_DATA_DIR
    else:
        data_dir = os.path.join(ROOT_DATA_DIR, "profiles", profile)

    return ProfilePaths(
        profile=profile,
        data_dir=data_dir,
        database_path=os.path.join(data_dir, "data_game.db"),
        attachments_dir=os.path.join(data_dir, "attachments"),
        projects_dir=os.path.join(data_dir, "projects"),
        bundle_staging_dir=os.path.join(data_dir, "bundle-staging"),
    )


def ensure_profile_dirs(paths: ProfilePaths) -> None:
    os.makedirs(paths.data_dir, exist_ok=True)
    os.makedirs(paths.attachments_dir, exist_ok=True)
    os.makedirs(paths.projects_dir, exist_ok=True)
    os.makedirs(paths.bundle_staging_dir, exist_ok=True)


def list_workspace_profiles() -> list[dict]:
    profiles: list[dict] = []
    default_paths = build_profile_paths(_DEFAULT_PROFILE)
    profiles.append(_profile_summary(default_paths))

    profiles_root = os.path.join(ROOT_DATA_DIR, "profiles")
    if os.path.isdir(profiles_root):
        for entry in sorted(os.listdir(profiles_root)):
            if not PROFILE_PATTERN.match(entry):
                continue
            path = os.path.join(profiles_root, entry)
            if not os.path.isdir(path):
                continue
            profiles.append(_profile_summary(build_profile_paths(entry)))

    return profiles


def _profile_summary(paths: ProfilePaths) -> dict:
    db_exists = os.path.isfile(paths.database_path)
    return {
        "name": paths.profile,
        "label": "Default workspace" if paths.profile == _DEFAULT_PROFILE else paths.profile,
        "dataDir": paths.data_dir,
        "hasDatabase": db_exists,
    }


def create_workspace_profile(name: str) -> ProfilePaths:
    profile = normalize_profile_name(name)
    if profile == _DEFAULT_PROFILE:
        raise ValueError("Reserved profile name. Choose another name.")
    if not PROFILE_PATTERN.match(profile):
        raise ValueError("Invalid profile name. Use letters, numbers, _ and - (max 32 chars).")

    paths = build_profile_paths(profile)
    if os.path.exists(paths.data_dir):
        raise ValueError(f"Workspace profile '{profile}' already exists.")

    ensure_profile_dirs(paths)
    return paths


def delete_workspace_profile(name: str) -> ProfilePaths:
    if _fixed_data_dir_from_env():
        raise ValueError("Workspace profiles are disabled on this server.")

    profile = (name or "").strip()
    if profile == _DEFAULT_PROFILE:
        raise ValueError("The default workspace cannot be deleted.")
    if not PROFILE_PATTERN.match(profile):
        raise ValueError("Invalid workspace name.")

    paths = build_profile_paths(profile)
    profile_dir = os.path.join(ROOT_DATA_DIR, "profiles", profile)
    if not os.path.isdir(profile_dir):
        raise ValueError(f"Workspace '{profile}' does not exist.")

    shutil.rmtree(profile_dir)
    return paths


def request_wants_verified_edit() -> bool:
    from flask import request

    return request.args.get(EDIT_VERIFIED_QUERY) == "1"
