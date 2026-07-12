"""Workspace sidebar layout for test scopes (folders and order).

Stored separately from scope payloads so export/import/Excel flows are unaffected.
"""

from __future__ import annotations

import json
import os
import uuid
from typing import Any

from backend.profile_context import ProfilePaths

LAYOUT_VERSION = 1
LAYOUT_FILENAME = ".scope-layout.json"


def layout_file_path(paths: ProfilePaths) -> str:
    return os.path.join(paths.data_dir, LAYOUT_FILENAME)


def _empty_layout() -> dict[str, Any]:
    return {"version": LAYOUT_VERSION, "tree": [], "collapsedFolderIds": []}


def _read_raw_layout(paths: ProfilePaths) -> dict[str, Any]:
    path = layout_file_path(paths)
    if not os.path.isfile(path):
        return _empty_layout()
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, json.JSONDecodeError):
        return _empty_layout()
    if not isinstance(data, dict):
        return _empty_layout()
    return data


def normalize_layout(layout: dict[str, Any] | None, scope_names: list[str]) -> dict[str, Any]:
    names = set(scope_names)
    seen: set[str] = set()
    tree: list[dict[str, Any]] = []

    def _collect_scopes(raw_scopes: Any) -> list[str]:
        result: list[str] = []
        if not isinstance(raw_scopes, list):
            return result
        for name in raw_scopes:
            if not isinstance(name, str):
                continue
            if name in names and name not in seen:
                seen.add(name)
                result.append(name)
        return result

    for node in (layout or {}).get("tree") or []:
        if not isinstance(node, dict):
            continue
        node_type = node.get("type")
        if node_type == "folder":
            folder_id = node.get("id")
            label = node.get("label")
            if not isinstance(folder_id, str) or not folder_id:
                continue
            if not isinstance(label, str) or not label.strip():
                label = "Folder"
            scopes = _collect_scopes(node.get("scopes"))
            tree.append({
                "type": "folder",
                "id": folder_id,
                "label": label.strip(),
                "scopes": scopes,
            })
        elif node_type == "scope":
            name = node.get("name")
            if isinstance(name, str) and name in names and name not in seen:
                seen.add(name)
                tree.append({"type": "scope", "name": name})

    for name in sorted(names - seen):
        tree.append({"type": "scope", "name": name})

    collapsed_raw = (layout or {}).get("collapsedFolderIds") or []
    folder_ids = {node["id"] for node in tree if node.get("type") == "folder"}
    collapsed = [
        folder_id
        for folder_id in collapsed_raw
        if isinstance(folder_id, str) and folder_id in folder_ids
    ]

    return {
        "version": LAYOUT_VERSION,
        "tree": tree,
        "collapsedFolderIds": collapsed,
    }


class ScopeLayoutService:
    def __init__(self, paths: ProfilePaths):
        self.paths = paths

    def load_layout(self, scope_names: list[str]) -> dict[str, Any]:
        raw = _read_raw_layout(self.paths)
        return normalize_layout(raw, scope_names)

    def save_layout(self, layout: dict[str, Any], scope_names: list[str]) -> dict[str, Any]:
        normalized = normalize_layout(layout, scope_names)
        path = layout_file_path(self.paths)
        os.makedirs(self.paths.data_dir, exist_ok=True)
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(normalized, handle, indent=2)
            handle.write("\n")
        return normalized


def new_folder_id() -> str:
    return f"f_{uuid.uuid4().hex[:10]}"
