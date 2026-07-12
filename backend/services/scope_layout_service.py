"""Workspace sidebar layout for test scopes (folders and order).

Stored separately from scope payloads so export/import/Excel flows are unaffected.
"""

from __future__ import annotations

import copy
import json
import os
import uuid
from typing import Any

from backend.profile_context import ProfilePaths

LAYOUT_VERSION = 1
LAYOUT_FILENAME = ".scope-layout.json"
BUNDLE_LAYOUT_FILENAME = "scope-layout.json"
MAX_RECENT_SCOPES = 8


def layout_file_path(paths: ProfilePaths) -> str:
    return os.path.join(paths.data_dir, LAYOUT_FILENAME)


def _empty_layout() -> dict[str, Any]:
    return {
        "version": LAYOUT_VERSION,
        "tree": [],
        "collapsedFolderIds": [],
        "pinnedScopeNames": [],
        "recentScopeNames": [],
        "archivedScopeNames": [],
        "showArchived": False,
    }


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


def _clean_scope_list(raw: Any, names: set[str], *, limit: int | None = None) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for name in raw or []:
        if not isinstance(name, str):
            continue
        if name in names and name not in seen:
            seen.add(name)
            result.append(name)
            if limit is not None and len(result) >= limit:
                break
    return result


def _remove_scopes_from_tree(tree: list[dict[str, Any]], scope_names: set[str]) -> list[dict[str, Any]]:
    cleaned: list[dict[str, Any]] = []
    for node in tree:
        if node.get("type") == "folder":
            scopes = [name for name in (node.get("scopes") or []) if name not in scope_names]
            cleaned.append({**node, "scopes": scopes})
        elif node.get("type") == "scope":
            if node.get("name") not in scope_names:
                cleaned.append(node)
        else:
            cleaned.append(node)
    return cleaned


def filter_layout_for_scopes(layout: dict[str, Any] | None, scope_names: list[str]) -> dict[str, Any]:
    allowed = set(scope_names)
    filtered_tree: list[dict[str, Any]] = []
    for node in (layout or {}).get("tree") or []:
        if not isinstance(node, dict):
            continue
        if node.get("type") == "folder":
            scopes = [name for name in (node.get("scopes") or []) if name in allowed]
            if scopes:
                filtered_tree.append({
                    "type": "folder",
                    "id": node.get("id"),
                    "label": node.get("label") or "Folder",
                    "scopes": scopes,
                })
        elif node.get("type") == "scope" and node.get("name") in allowed:
            filtered_tree.append({"type": "scope", "name": node["name"]})

    return {
        "version": LAYOUT_VERSION,
        "tree": filtered_tree,
        "collapsedFolderIds": list((layout or {}).get("collapsedFolderIds") or []),
        "pinnedScopeNames": _clean_scope_list((layout or {}).get("pinnedScopeNames"), allowed),
        "recentScopeNames": _clean_scope_list((layout or {}).get("recentScopeNames"), allowed, limit=MAX_RECENT_SCOPES),
        "archivedScopeNames": _clean_scope_list((layout or {}).get("archivedScopeNames"), allowed),
        "showArchived": bool((layout or {}).get("showArchived")),
    }


def merge_imported_layout(
    local: dict[str, Any] | None,
    incoming: dict[str, Any] | None,
    imported_scope_names: list[str],
    all_scope_names: list[str],
) -> dict[str, Any]:
    if not incoming or not imported_scope_names:
        return normalize_layout(local, all_scope_names)

    imported = set(imported_scope_names)
    result = copy.deepcopy(local or _empty_layout())
    result["tree"] = _remove_scopes_from_tree(result.get("tree") or [], imported)

    incoming_filtered = filter_layout_for_scopes(incoming, list(imported))
    merged_tree = list(result.get("tree") or [])
    for node in incoming_filtered.get("tree") or []:
        if node.get("type") == "folder":
            existing = next(
                (item for item in merged_tree if item.get("type") == "folder" and item.get("id") == node.get("id")),
                None,
            )
            if existing:
                seen = set(existing.get("scopes") or [])
                for name in node.get("scopes") or []:
                    if name not in seen:
                        existing["scopes"].append(name)
                        seen.add(name)
            else:
                merged_tree.append(copy.deepcopy(node))
        elif node.get("type") == "scope":
            merged_tree.append(copy.deepcopy(node))
    result["tree"] = merged_tree

    for key in ("pinnedScopeNames", "recentScopeNames"):
        incoming_values = [
            name for name in (incoming_filtered.get(key) or [])
            if name in imported
        ]
        local_values = [
            name for name in (result.get(key) or [])
            if name not in imported
        ]
        result[key] = local_values + incoming_values

    incoming_archived = [
        name for name in (incoming_filtered.get("archivedScopeNames") or [])
        if name in imported
    ]
    local_archived = [
        name for name in (result.get("archivedScopeNames") or [])
        if name not in imported
    ]
    result["archivedScopeNames"] = local_archived + incoming_archived

    return normalize_layout(result, all_scope_names)


def normalize_layout(layout: dict[str, Any] | None, scope_names: list[str]) -> dict[str, Any]:
    names = set(scope_names)
    seen: set[str] = set()
    tree: list[dict[str, Any]] = []
    archived = set(_clean_scope_list((layout or {}).get("archivedScopeNames"), names))

    def _collect_scopes(raw_scopes: Any) -> list[str]:
        result: list[str] = []
        if not isinstance(raw_scopes, list):
            return result
        for name in raw_scopes:
            if not isinstance(name, str):
                continue
            if name in names and name not in seen and name not in archived:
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
            if (
                isinstance(name, str)
                and name in names
                and name not in seen
                and name not in archived
            ):
                seen.add(name)
                tree.append({"type": "scope", "name": name})

    for name in sorted(names - seen - archived):
        tree.append({"type": "scope", "name": name})

    folder_ids = {node["id"] for node in tree if node.get("type") == "folder"}
    collapsed = [
        folder_id
        for folder_id in (layout or {}).get("collapsedFolderIds") or []
        if isinstance(folder_id, str) and folder_id in folder_ids
    ]

    return {
        "version": LAYOUT_VERSION,
        "tree": tree,
        "collapsedFolderIds": collapsed,
        "pinnedScopeNames": _clean_scope_list((layout or {}).get("pinnedScopeNames"), names),
        "recentScopeNames": _clean_scope_list(
            (layout or {}).get("recentScopeNames"),
            names,
            limit=MAX_RECENT_SCOPES,
        ),
        "archivedScopeNames": _clean_scope_list(archived, names),
        "showArchived": bool((layout or {}).get("showArchived")),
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
