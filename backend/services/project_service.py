"""Load and persist test scopes (projects) in the active workspace database."""

import copy
import json
import os
import re
from datetime import datetime, timezone

from backend.db.database import Database, is_scope_deleted, unmark_scope_deleted
from backend.profile_context import ProfilePaths, request_wants_verified_edit

SAFE_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9_-]+$")
EMPTY_GRAPH = {"nodes": [], "edges": []}
EMPTY_OVERVIEW = {"nodes": [], "edges": []}
VERIFIED_LOCK_MESSAGE = (
    "This test scope is complete and locked. Unlock it in the scope panel before changing test content."
)

SCOPE_STATUS_COMPLETE = "complete"
SCOPE_STATUS_IN_PROGRESS = "in_progress"
SCOPE_STATUS_NOT_COMPLETE = "not_complete"
VALID_SCOPE_STATUSES = {
    SCOPE_STATUS_COMPLETE,
    SCOPE_STATUS_IN_PROGRESS,
    SCOPE_STATUS_NOT_COMPLETE,
}


def _normalize_scope_status(meta: dict | None) -> str:
    meta = meta or {}
    status = meta.get("scopeStatus")
    if status in VALID_SCOPE_STATUSES:
        return status
    return SCOPE_STATUS_COMPLETE if meta.get("verified") else SCOPE_STATUS_NOT_COMPLETE


def _count_nodes_edges(data: dict) -> tuple[int, int]:
    if "overview" in data or "subProjects" in data:
        nodes = len(data.get("overview", EMPTY_OVERVIEW).get("nodes", []))
        edges = len(data.get("overview", EMPTY_OVERVIEW).get("edges", []))
        for sub in data.get("subProjects", {}).values():
            nodes += len(sub.get("nodes", []))
            edges += len(sub.get("edges", []))
        return nodes, edges
    return len(data.get("nodes", [])), len(data.get("edges", []))


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_graph(row) -> dict:
    try:
        return json.loads(row["graph_json"])
    except json.JSONDecodeError as exc:
        raise ValueError(f"Corrupt graph data for project '{row['name']}'") from exc


def _extract_graph_body(data: dict) -> dict:
    if "overview" in data or "subProjects" in data:
        return {
            "overview": data.get("overview") or EMPTY_OVERVIEW,
            "subProjects": data.get("subProjects") or {},
        }
    return {
        "nodes": data.get("nodes") or [],
        "edges": data.get("edges") or [],
    }


def _canonical_graph_snapshot(data: dict) -> str:
    """Normalized graph fingerprint — ignores sub-pixel layout drift (same rules as bundle diff)."""
    from backend.services.bundle_service import (
        _canonical_edge,
        _canonical_node,
        _sanitize_overview_edges,
        _stable,
        sanitize_scope_payload,
    )
    from backend.services.excel_format import normalize_project

    payload = sanitize_scope_payload(normalize_project(copy.deepcopy(data)))
    body = _extract_graph_body(payload)

    def canon_nodes(nodes: list | None) -> list[dict]:
        return sorted(
            [_canonical_node(node) for node in (nodes or []) if isinstance(node, dict)],
            key=lambda node: (node.get("type"), node.get("label"), node.get("slug", "")),
        )

    def canon_edges(edges: list | None) -> list[dict]:
        return sorted(
            [_canonical_edge(edge) for edge in (edges or []) if isinstance(edge, dict)],
            key=lambda edge: (edge.get("from"), edge.get("to"), edge.get("dependency")),
        )

    if "overview" in body or "subProjects" in body:
        overview = body.get("overview") or EMPTY_OVERVIEW
        snapshot = {
            "overview": {
                "nodes": canon_nodes(overview.get("nodes")),
                "edges": canon_edges(_sanitize_overview_edges(overview.get("edges"))),
            },
            "subProjects": {},
        }
        for slug in sorted((body.get("subProjects") or {}).keys()):
            module = body["subProjects"][slug] or {}
            snapshot["subProjects"][slug] = {
                "nodes": canon_nodes(module.get("nodes")),
                "edges": canon_edges(module.get("edges")),
            }
        return _stable(snapshot)

    return _stable({
        "nodes": canon_nodes(body.get("nodes")),
        "edges": canon_edges(body.get("edges")),
    })


def _scope_graph_changed(existing: dict, incoming: dict) -> bool:
    incoming_canon = _canonical_graph_snapshot(incoming)
    if _canonical_graph_snapshot(existing) == incoming_canon:
        return False
    # Allow saves when incoming matches a sanitized view of existing data
    # (edge dedup / layout normalization without real content edits).
    from backend.services.bundle_service import normalize_project, sanitize_scope_payload

    existing_sanitized = sanitize_scope_payload(normalize_project(copy.deepcopy(existing)))
    return _canonical_graph_snapshot(existing_sanitized) != incoming_canon


def _is_verified_scope(data: dict) -> bool:
    meta = data.get("meta") or {}
    return _normalize_scope_status(meta) == SCOPE_STATUS_COMPLETE


class ProjectService:
    def __init__(self, database: Database | None = None, paths: ProfilePaths | None = None) -> None:
        self.paths = paths or (database.paths if database else None)
        self.db = database or Database()

    def _validate_name(self, name: str) -> None:
        if not SAFE_NAME_PATTERN.match(name):
            raise ValueError(
                "Invalid test scope name. Use letters, numbers, _ and - only."
            )

    def _ensure_verified_edit_allowed(self, existing: dict | None, incoming: dict) -> None:
        if not existing or not _is_verified_scope(existing):
            return
        if request_wants_verified_edit():
            return
        if not _scope_graph_changed(existing, incoming):
            return
        raise ValueError(VERIFIED_LOCK_MESSAGE)

    def list_projects(self) -> list[dict]:
        projects = []
        for row in self.db.list_projects():
            try:
                data = _parse_graph(row)
                node_count, edge_count = _count_nodes_edges(data)
                meta = data.get("meta", {})
                scope_status = _normalize_scope_status(meta)
                projects.append({
                    "name": row["name"],
                    "nodeCount": node_count,
                    "edgeCount": edge_count,
                    "updatedAt": row["updated_at"] or meta.get("updatedAt"),
                    "verified": scope_status == SCOPE_STATUS_COMPLETE,
                    "scopeStatus": scope_status,
                })
            except ValueError:
                projects.append({
                    "name": row["name"],
                    "nodeCount": 0,
                    "edgeCount": 0,
                    "updatedAt": row["updated_at"],
                    "corrupt": True,
                })
        return projects

    def get_project_meta(self, name: str) -> dict:
        self._validate_name(name)
        row = self.db.get_project(name)
        meta = {
            "name": name,
            "nodeCount": 0,
            "edgeCount": 0,
            "updatedAt": None,
        }
        if row:
            data = _parse_graph(row)
            meta["nodeCount"], meta["edgeCount"] = _count_nodes_edges(data)
            meta["updatedAt"] = row["updated_at"] or data.get("meta", {}).get("updatedAt")
        return meta

    def load_project(self, name: str) -> dict:
        self._validate_name(name)
        row = self.db.get_project(name)
        if not row:
            return {
                "meta": {
                    "name": name,
                    "description": "",
                    "createdAt": _utc_now(),
                    "updatedAt": _utc_now(),
                },
                **EMPTY_GRAPH,
            }

        data = _parse_graph(row)
        data.setdefault("meta", {"name": name, "description": row["description"]})
        data.setdefault("nodes", [])
        data.setdefault("edges", [])
        from backend.services.bundle_service import normalize_project, sanitize_scope_payload

        return sanitize_scope_payload(normalize_project(data))

    def save_project(self, name: str, payload: dict, revive_deleted: bool = False) -> dict:
        self._validate_name(name)
        data_dir = self.db.paths.data_dir
        if is_scope_deleted(name, data_dir) and not revive_deleted:
            raise ValueError(
                f"Test scope '{name}' was deleted. Create it again explicitly or import with revive."
            )

        now = _utc_now()

        row = self.db.get_project(name)
        existing_meta = {}
        existing_data = None
        created_at = now
        if row:
            try:
                existing_data = _parse_graph(row)
                existing_meta = existing_data.get("meta", {})
                created_at = row["created_at"] or existing_meta.get("createdAt", now)
            except ValueError:
                existing_meta = {}
                created_at = row["created_at"] or now

        incoming_payload = copy.deepcopy(payload or {})
        from backend.services.bundle_service import normalize_project, sanitize_scope_payload

        incoming_payload = sanitize_scope_payload(normalize_project(incoming_payload))
        self._ensure_verified_edit_allowed(existing_data, incoming_payload)

        incoming_meta = incoming_payload.get("meta", {}) or {}

        meta_block = {
            **{
                key: value
                for key, value in existing_meta.items()
                if key not in ("name", "updatedAt")
            },
            **{
                key: value
                for key, value in incoming_meta.items()
                if key not in ("name", "createdAt", "updatedAt")
            },
            "name": name,
            "description": incoming_meta.get("description", existing_meta.get("description", "")),
            "createdAt": existing_meta.get("createdAt", created_at),
            "updatedAt": now,
        }

        if "overview" in incoming_payload or "subProjects" in incoming_payload:
            graph_data = {
                "meta": meta_block,
                "overview": incoming_payload.get("overview", EMPTY_OVERVIEW),
                "subProjects": incoming_payload.get("subProjects", {}),
            }
        else:
            graph_data = {
                "meta": meta_block,
                "nodes": incoming_payload.get("nodes", []),
                "edges": incoming_payload.get("edges", []),
            }

        self.db.upsert_project(
            name=name,
            description=meta_block["description"],
            graph_data=graph_data,
            created_at=meta_block["createdAt"],
            updated_at=now,
        )
        if revive_deleted:
            unmark_scope_deleted(name, data_dir)
        return meta_block

    def delete_project(self, name: str) -> bool:
        self._validate_name(name)
        row = self.db.get_project(name)
        if row:
            try:
                existing = _parse_graph(row)
                if _is_verified_scope(existing) and not request_wants_verified_edit():
                    raise ValueError(VERIFIED_LOCK_MESSAGE)
            except ValueError as exc:
                if str(exc) == VERIFIED_LOCK_MESSAGE:
                    raise
        deleted = self.db.delete_project(name)
        if deleted:
            legacy_path = os.path.join(self.db.paths.projects_dir, f"{name}.json")
            try:
                if os.path.isfile(legacy_path):
                    os.remove(legacy_path)
            except OSError:
                pass
        return deleted

    def rename_project(self, old_name: str, new_name: str) -> dict:
        self._validate_name(old_name)
        self._validate_name(new_name)
        if old_name == new_name:
            return self.get_project_meta(new_name)

        row = self.db.get_project(old_name)
        if not row:
            raise ValueError(f"Test scope '{old_name}' not found.")

        data = _parse_graph(row)
        if _is_verified_scope(data) and not request_wants_verified_edit():
            raise ValueError(VERIFIED_LOCK_MESSAGE)

        now = _utc_now()
        meta_block = {
            **data.get("meta", {}),
            "name": new_name,
            "description": row["description"] or data.get("meta", {}).get("description", ""),
            "updatedAt": now,
        }
        data["meta"] = meta_block

        renamed = self.db.rename_project(old_name, new_name)
        if not renamed:
            raise ValueError(f"Test scope '{old_name}' not found.")

        self.db.upsert_project(
            name=new_name,
            description=meta_block["description"],
            graph_data=data if ("overview" in data or "subProjects" in data) else {
                "meta": meta_block,
                "nodes": data.get("nodes", []),
                "edges": data.get("edges", []),
            },
            created_at=row["created_at"] or meta_block.get("createdAt", now),
            updated_at=now,
        )
        unmark_scope_deleted(new_name, self.db.paths.data_dir)

        legacy_path = os.path.join(self.db.paths.projects_dir, f"{old_name}.json")
        try:
            if os.path.isfile(legacy_path):
                os.remove(legacy_path)
        except OSError:
            pass

        return meta_block
