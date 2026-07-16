"""Team bundle export/import — multi-scope ZIP with attachments and diff review."""

from __future__ import annotations

import copy
import io
import json
import os
import re
import shutil
import uuid
import zipfile
from datetime import datetime, timezone
from typing import Any

from backend.runtime import get_attachment_service, get_profile_paths, get_project_service
from backend.services.excel_format import normalize_project, resolve_attachment_path
from backend.services.scope_layout_service import ScopeLayoutService, merge_bundle_layout, normalize_layout

BUNDLE_FORMAT = "data-game-bundle"
BUNDLE_VERSION = "1.2"
_SYNTH_EDGE_PREFIX = "xmod:"
_BUNDLE_ID_RE = re.compile(r"^[a-f0-9]{32}$")
_SAFE_RELATIVE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")

META_KEYS = ("description", "release", "ciPipelineUrl", "changelog")
NODE_KEYS = (
    "label", "type", "tags", "notes", "runStatus", "sections", "x", "y",
    "slug", "description", "viewerShowTags", "viewerShowNotes", "viewerShowDescription",
)
EDGE_KEYS = ("from", "to", "dependency")

_VALID_DEPENDENCIES = frozenset({
    "required", "optional", "suggests", "parallel", "conditional", "fallback", "exclusive",
})


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_safe_bundle_id(bundle_id: str) -> bool:
    return bool(bundle_id and _BUNDLE_ID_RE.fullmatch(bundle_id))


def _safe_entry_name(name: str) -> str | None:
    """Return a basename-only name if it cannot escape its parent directory."""
    if not isinstance(name, str) or not name:
        return None
    normalized = name.replace("\\", "/").strip("/")
    if not normalized or "/" in normalized or normalized in {".", ".."}:
        return None
    base = os.path.basename(normalized)
    if base != normalized or not _SAFE_RELATIVE_RE.fullmatch(base):
        return None
    return base


def _resolve_under(parent: str, *parts: str) -> str:
    """Join path parts and ensure the result stays under parent (Zip Slip safe)."""
    parent_real = os.path.realpath(parent)
    candidate = os.path.realpath(os.path.join(parent_real, *parts))
    if candidate != parent_real and not candidate.startswith(parent_real + os.sep):
        raise ValueError("Unsafe path in team bundle.")
    return candidate


def _safe_extract_zip(archive: zipfile.ZipFile, dest_dir: str) -> None:
    """Extract a ZIP while rejecting path traversal (Zip Slip)."""
    dest_root = os.path.realpath(dest_dir)
    for info in archive.infolist():
        member = info.filename.replace("\\", "/")
        parts = [part for part in member.split("/") if part and part != "."]
        if any(part == ".." for part in parts):
            raise ValueError(f"Unsafe path in team bundle: {info.filename}")
        if not parts:
            continue
        if member.endswith("/"):
            target_dir = _resolve_under(dest_root, *parts)
            os.makedirs(target_dir, exist_ok=True)
            continue
        target_path = _resolve_under(dest_root, *parts)
        os.makedirs(os.path.dirname(target_path), exist_ok=True)
        with archive.open(info) as source, open(target_path, "wb") as target:
            shutil.copyfileobj(source, target)

def _stable(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, default=str)


def _normalize_coord(value: Any, grid: int = 8) -> int:
    """Snap layout coordinates to a coarse grid — ignores sub-pixel drift on save."""
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return 0
    return int(round(numeric / grid) * grid)


def _normalize_tags(tags: Any) -> list:
    return list(tags) if isinstance(tags, list) else []


def _normalize_text(value: Any) -> str:
    return str(value or "").strip()


def _normalize_run_status(status: Any, node_type: str | None = None) -> str | None:
    if node_type == "subproject":
        return None
    if status in ("not_run", "pass", "fail", "blocked"):
        return status
    return "not_run"


def _normalize_viewer_flag(value: Any) -> bool:
    return value is not False


def _canonical_sections(sections: Any) -> list[dict]:
    result: list[dict] = []
    for section in sections or []:
        if not isinstance(section, dict):
            continue
        result.append({
            "title": _normalize_text(section.get("title")),
            "fields": [
                {
                    "label": _normalize_text(field.get("label")),
                    "value": str(field.get("value") if field.get("value") is not None else ""),
                    "type": field.get("type") or "text",
                }
                for field in (section.get("fields") or [])
                if isinstance(field, dict)
            ],
        })
    return result


def _canonical_node(node: dict) -> dict:
    node_type = node.get("type") or "feature"
    canonical: dict[str, Any] = {
        "label": _normalize_text(node.get("label")) or "Unnamed",
        "type": node_type,
        "tags": _normalize_tags(node.get("tags")),
        "notes": _normalize_text(node.get("notes")),
        "x": _normalize_coord(node.get("x")),
        "y": _normalize_coord(node.get("y")),
        "viewerShowTags": _normalize_viewer_flag(node.get("viewerShowTags")),
        "viewerShowNotes": _normalize_viewer_flag(node.get("viewerShowNotes")),
        "viewerShowDescription": _normalize_viewer_flag(node.get("viewerShowDescription")),
    }
    if node_type == "subproject":
        canonical["slug"] = _normalize_text(node.get("slug"))
        canonical["description"] = _normalize_text(node.get("description"))
    elif node_type == "output":
        canonical["targets"] = sorted(
            [
                {
                    "slug": _normalize_text(target.get("slug")),
                    "dependency": (
                        target.get("dependency")
                        if target.get("dependency") in _VALID_DEPENDENCIES
                        else "required"
                    ),
                }
                for target in (node.get("targets") or [])
                if isinstance(target, dict) and _normalize_text(target.get("slug"))
            ],
            key=lambda item: item["slug"],
        )
    else:
        canonical["runStatus"] = _normalize_run_status(node.get("runStatus"), node_type)
        canonical["sections"] = _canonical_sections(node.get("sections"))
    return canonical


def _canonical_edge(edge: dict) -> dict:
    dependency = edge.get("dependency") or "required"
    if dependency not in _VALID_DEPENDENCIES:
        dependency = "required"
    return {
        "from": edge.get("from"),
        "to": edge.get("to"),
        "dependency": dependency,
    }


def _canonical_meta_value(key: str, value: Any) -> Any:
    if key == "changelog":
        return value if isinstance(value, list) else []
    if isinstance(value, str):
        return value.strip()
    return value


def _attachment_filename(value: str) -> str | None:
    if not value:
        return None
    match = re.search(r"/api/attachments/([^/?#]+)", str(value))
    filename = match.group(1) if match else os.path.basename(str(value))
    return filename or None


def collect_attachment_filenames(payload: dict) -> set[str]:
    found: set[str] = set()

    def walk_nodes(nodes: list[dict]) -> None:
        for node in nodes or []:
            for section in node.get("sections") or []:
                for field in section.get("fields") or []:
                    if field.get("type") == "image":
                        name = _attachment_filename(field.get("value", ""))
                        if name:
                            found.add(name)

    overview = payload.get("overview") or {}
    walk_nodes(overview.get("nodes") or [])
    for module in (payload.get("subProjects") or {}).values():
        walk_nodes(module.get("nodes") or [])
    walk_nodes(payload.get("nodes") or [])
    return found


def _sanitize_overview_edges(edges: list | None) -> list[dict]:
    """Keep only persisted manual overview links (drop legacy synthesized exit edges)."""
    cleaned: list[dict] = []
    for edge in edges or []:
        if not isinstance(edge, dict):
            continue
        edge_id = str(edge.get("id") or "")
        if edge_id.startswith(_SYNTH_EDGE_PREFIX):
            continue
        cleaned.append(edge)
    return cleaned


def _normalize_output_node(node: dict) -> dict:
    result = copy.deepcopy(node)
    result["type"] = "output"
    result["sections"] = []
    result["targets"] = [
        {
            "slug": _normalize_text(target.get("slug")),
            "dependency": (
                target.get("dependency")
                if target.get("dependency") in _VALID_DEPENDENCIES
                else "required"
            ),
        }
        for target in (node.get("targets") or [])
        if isinstance(target, dict) and _normalize_text(target.get("slug"))
    ]
    return result


def _snap_node_layout_coords(node: dict) -> None:
    if not isinstance(node, dict):
        return
    node["x"] = _normalize_coord(node.get("x"))
    node["y"] = _normalize_coord(node.get("y"))


def _snap_graph_layout_coords(payload: dict) -> None:
    overview = payload.get("overview")
    if isinstance(overview, dict):
        for node in overview.get("nodes") or []:
            _snap_node_layout_coords(node)

    for module in (payload.get("subProjects") or {}).values():
        if not isinstance(module, dict):
            continue
        for node in module.get("nodes") or []:
            _snap_node_layout_coords(node)

    for node in payload.get("nodes") or []:
        _snap_node_layout_coords(node)


def sanitize_scope_payload(payload: dict) -> dict:
    """Normalize scope JSON for team bundle export/import."""
    data = copy.deepcopy(payload)
    overview = data.setdefault("overview", {"nodes": [], "edges": [], "groups": []})
    overview["nodes"] = overview.get("nodes") or []
    overview["edges"] = _sanitize_overview_edges(overview.get("edges"))
    overview["groups"] = overview.get("groups") or []
    overview["groupEdges"] = overview.get("groupEdges") or []

    sub_projects = data.setdefault("subProjects", {})
    for module in sub_projects.values():
        if not isinstance(module, dict):
            continue
        module["nodes"] = module.get("nodes") or []
        module["edges"] = module.get("edges") or []
        module["groups"] = module.get("groups") or []
        module["groupEdges"] = module.get("groupEdges") or []
        module["nodes"] = [
            _normalize_output_node(node) if node.get("type") == "output" else node
            for node in module["nodes"]
            if isinstance(node, dict)
        ]

    _snap_graph_layout_coords(data)
    return data


def _format_output_targets(targets: list[dict]) -> str:
    if not targets:
        return "local flow end"
    return ", ".join(f"{item['slug']} ({item['dependency']})" for item in targets)


def _node_diff_detail(node: dict) -> str:
    if node.get("type") == "output":
        targets = _canonical_node(node).get("targets") or []
        return f"Module exit → {_format_output_targets(targets)}"
    return node.get("type", "step")


def remap_attachment_urls(payload: dict, url_map: dict[str, str]) -> dict:
    data = copy.deepcopy(payload)

    def rewrite(value: str) -> str:
        filename = _attachment_filename(value)
        if filename and filename in url_map:
            return url_map[filename]
        return value

    def walk_nodes(nodes: list[dict]) -> None:
        for node in nodes or []:
            for section in node.get("sections") or []:
                for field in section.get("fields") or []:
                    if field.get("type") == "image" and field.get("value"):
                        field["value"] = rewrite(field["value"])

    if "overview" in data:
        walk_nodes((data.get("overview") or {}).get("nodes") or [])
        for module in (data.get("subProjects") or {}).values():
            walk_nodes(module.get("nodes") or [])
    else:
        walk_nodes(data.get("nodes") or [])
    return data


class BundleExportService:
    @property
    def projects(self):
        return get_project_service()

    @property
    def attachments(self):
        return get_attachment_service()

    def export_bundle(self, scope_names: list[str] | None = None) -> tuple[bytes, str]:
        if scope_names:
            names = scope_names
        else:
            names = [row["name"] for row in self.projects.list_projects()]

        if not names:
            raise ValueError("No test scopes to export.")

        buffer = io.BytesIO()
        all_attachments: set[str] = set()
        exported_scopes: list[str] = []

        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
            for name in names:
                raw = self.projects.load_project(name)
                if not raw.get("meta", {}).get("name"):
                    raw.setdefault("meta", {})["name"] = name
                payload = sanitize_scope_payload(normalize_project(raw))
                exported_scopes.append(name)
                all_attachments |= collect_attachment_filenames(payload)
                scope_bytes = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
                archive.writestr(f"scopes/{name}.json", scope_bytes)

            for filename in sorted(all_attachments):
                path = self.attachments.resolve_path(filename)
                if path:
                    archive.write(path, f"attachments/{filename}")

            layout_service = ScopeLayoutService(get_profile_paths())
            # Always include sidebar folders + order for the exported scopes
            # (empty folders are kept so teammates get the same organization).
            full_names = [row["name"] for row in self.projects.list_projects()]
            full_layout = layout_service.load_layout(full_names)
            scope_layout = normalize_layout(full_layout, exported_scopes)
            archive.writestr(
                "scope-layout.json",
                json.dumps(scope_layout, ensure_ascii=False, indent=2).encode("utf-8"),
            )

            folder_count = sum(1 for node in scope_layout.get("tree") or [] if node.get("type") == "folder")
            manifest = {
                "format": BUNDLE_FORMAT,
                "version": BUNDLE_VERSION,
                "exportedAt": _utc_now(),
                "scopes": exported_scopes,
                "attachments": sorted(all_attachments),
                "scopeLayout": True,
                "folderCount": folder_count,
            }
            archive.writestr(
                "manifest.json",
                json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"),
            )

        stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        return buffer.getvalue(), f"data_game_team_bundle_{stamp}.zip"


class BundleImportService:
    @property
    def projects(self):
        return get_project_service()

    @property
    def attachments(self):
        return get_attachment_service()

    @property
    def _staging_dir(self) -> str:
        return get_profile_paths().bundle_staging_dir

    def _stage_zip(self, zip_bytes: bytes) -> str:
        os.makedirs(self._staging_dir, exist_ok=True)
        bundle_id = uuid.uuid4().hex
        root = _resolve_under(self._staging_dir, bundle_id)
        os.makedirs(root, exist_ok=True)
        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as archive:
            _safe_extract_zip(archive, root)
        return bundle_id

    def _bundle_root(self, bundle_id: str) -> str:
        if not _is_safe_bundle_id(bundle_id):
            raise ValueError("Invalid team bundle session id.")
        return _resolve_under(self._staging_dir, bundle_id)

    def _load_bundle(self, bundle_id: str) -> dict:
        root = self._bundle_root(bundle_id)
        manifest_path = _resolve_under(root, "manifest.json")
        if not os.path.isfile(manifest_path):
            raise ValueError("Invalid team bundle: manifest.json is missing.")

        with open(manifest_path, encoding="utf-8") as handle:
            manifest = json.load(handle)

        if manifest.get("format") != BUNDLE_FORMAT:
            raise ValueError("Unsupported bundle format.")

        scopes_dir = _resolve_under(root, "scopes")
        incoming: dict[str, dict] = {}
        if os.path.isdir(scopes_dir):
            for filename in os.listdir(scopes_dir):
                safe_name = _safe_entry_name(filename)
                if not safe_name or not safe_name.endswith(".json"):
                    continue
                scope_name = safe_name[:-5]
                scope_path = _resolve_under(scopes_dir, safe_name)
                with open(scope_path, encoding="utf-8") as handle:
                    incoming[scope_name] = sanitize_scope_payload(normalize_project(json.load(handle)))

        attachments_dir = os.path.join(root, "attachments")
        bundled_attachments: dict[str, str] = {}
        if os.path.isdir(attachments_dir):
            for filename in os.listdir(attachments_dir):
                safe_name = _safe_entry_name(filename)
                if not safe_name:
                    continue
                bundled_attachments[safe_name] = _resolve_under(attachments_dir, safe_name)

        scope_layout = None
        layout_path = _resolve_under(root, "scope-layout.json")
        if os.path.isfile(layout_path):
            try:
                with open(layout_path, encoding="utf-8") as handle:
                    scope_layout = json.load(handle)
            except (OSError, json.JSONDecodeError):
                scope_layout = None

        return {
            "manifest": manifest,
            "scopes": incoming,
            "attachments": bundled_attachments,
            "scopeLayout": scope_layout,
            "root": root,
        }

    def preview_bundle(self, zip_bytes: bytes) -> dict:
        bundle_id = self._stage_zip(zip_bytes)
        bundle = self._load_bundle(bundle_id)
        tree = self._build_diff_tree(bundle["scopes"])
        summary = {
            "new": sum(1 for s in tree if s["status"] == "new"),
            "modified": sum(1 for s in tree if s["status"] == "modified"),
            "unchanged": sum(1 for s in tree if s["status"] == "unchanged"),
        }
        layout = bundle.get("scopeLayout") or {}
        folder_count = sum(
            1
            for node in (layout.get("tree") or [])
            if isinstance(node, dict) and node.get("type") == "folder"
        )
        return {
            "bundleId": bundle_id,
            "summary": summary,
            "scopes": tree,
            "attachmentCount": len(bundle["attachments"]),
            "scopeCount": len(bundle["scopes"]),
            "folderCount": folder_count,
        }

    def _stage_scopes_from_profile(
        self,
        source_profile: str,
        scope_names: list[str] | None = None,
    ) -> tuple[str, dict[str, dict]]:
        from backend.db.database import Database
        from backend.profile_context import build_profile_paths, normalize_profile_name
        from backend.services.project_service import ProjectService

        source = normalize_profile_name(source_profile)
        source_paths = build_profile_paths(source)
        source_db = Database(source_paths)
        source_projects = ProjectService(database=source_db, paths=source_paths)

        if scope_names:
            names = scope_names
        else:
            names = [row["name"] for row in source_db.list_projects()]

        if not names:
            raise ValueError("No test scopes in the source workspace.")

        incoming: dict[str, dict] = {}
        for name in names:
            payload = source_projects.load_project(name)
            payload.setdefault("meta", {})["name"] = name
            incoming[name] = sanitize_scope_payload(normalize_project(payload))

        os.makedirs(self._staging_dir, exist_ok=True)
        bundle_id = uuid.uuid4().hex
        root = os.path.join(self._staging_dir, bundle_id)
        scopes_dir = os.path.join(root, "scopes")
        attachments_dir = os.path.join(root, "attachments")
        os.makedirs(scopes_dir, exist_ok=True)
        os.makedirs(attachments_dir, exist_ok=True)

        bundled_attachments: dict[str, str] = {}
        for scope_name, payload in incoming.items():
            for filename in collect_attachment_filenames(payload):
                src = os.path.join(source_paths.attachments_dir, filename)
                if os.path.isfile(src):
                    dest = os.path.join(attachments_dir, filename)
                    if not os.path.isfile(dest):
                        shutil.copy2(src, dest)
                    bundled_attachments[filename] = dest
            with open(os.path.join(scopes_dir, f"{scope_name}.json"), "w", encoding="utf-8") as handle:
                json.dump(payload, handle, ensure_ascii=False, indent=2)

        layout_service = ScopeLayoutService(source_paths)
        # Match team-bundle export: load full source layout, then keep folders
        # (including empty ones) for the scopes included in this merge.
        full_names = [row["name"] for row in source_db.list_projects()]
        full_layout = layout_service.load_layout(full_names)
        scope_layout = normalize_layout(full_layout, sorted(incoming.keys()))
        with open(os.path.join(root, "scope-layout.json"), "w", encoding="utf-8") as handle:
            json.dump(scope_layout, handle, ensure_ascii=False, indent=2)
            handle.write("\n")

        folder_count = sum(1 for node in scope_layout.get("tree") or [] if node.get("type") == "folder")
        manifest = {
            "format": BUNDLE_FORMAT,
            "version": BUNDLE_VERSION,
            "exportedAt": _utc_now(),
            "scopes": sorted(incoming.keys()),
            "attachments": sorted(bundled_attachments.keys()),
            "sourceProfile": source,
            "scopeLayout": True,
            "folderCount": folder_count,
        }
        with open(os.path.join(root, "manifest.json"), "w", encoding="utf-8") as handle:
            json.dump(manifest, handle, ensure_ascii=False, indent=2)

        return bundle_id, incoming

    def preview_workspace_merge(
        self,
        source_profile: str,
        scope_names: list[str] | None = None,
    ) -> dict:
        from backend.runtime import get_active_profile_name

        source = (source_profile or "").strip()
        target = get_active_profile_name()
        if not source:
            raise ValueError("Source workspace is required.")
        if source == target:
            raise ValueError("Pick a workspace different from the active one.")

        bundle_id, incoming = self._stage_scopes_from_profile(source, scope_names)
        tree = self._build_diff_tree(incoming)
        summary = {
            "new": sum(1 for item in tree if item["status"] == "new"),
            "modified": sum(1 for item in tree if item["status"] == "modified"),
            "unchanged": sum(1 for item in tree if item["status"] == "unchanged"),
        }
        attachment_count = sum(
            len(collect_attachment_filenames(payload))
            for payload in incoming.values()
        )
        folder_count = 0
        manifest_path = os.path.join(self._bundle_root(bundle_id), "manifest.json")
        if os.path.isfile(manifest_path):
            try:
                with open(manifest_path, encoding="utf-8") as handle:
                    folder_count = int((json.load(handle) or {}).get("folderCount") or 0)
            except (OSError, json.JSONDecodeError, TypeError, ValueError):
                folder_count = 0
        return {
            "bundleId": bundle_id,
            "sourceProfile": source,
            "targetProfile": target,
            "summary": summary,
            "scopes": tree,
            "attachmentCount": attachment_count,
            "scopeCount": len(incoming),
            "folderCount": folder_count,
        }

    def apply_bundle(self, bundle_id: str, selected_ids: list[str]) -> dict:
        root = self._bundle_root(bundle_id)
        if not os.path.isdir(root):
            raise ValueError("Import session expired. Upload the bundle again.")

        bundle = self._load_bundle(bundle_id)
        selected = set(selected_ids or [])
        applied: list[str] = []
        layout_applied = False
        folder_count = 0

        try:
            for scope_name, incoming in bundle["scopes"].items():
                scope_key = f"scope:{scope_name}"
                if scope_key not in selected and not self._scope_has_selection(scope_name, selected):
                    continue

                local_row = self.projects.db.get_project(scope_name)
                local = normalize_project(self.projects.load_project(scope_name)) if local_row else None
                merged = self._merge_scope(scope_name, local, incoming, selected)
                merged = sanitize_scope_payload(merged)
                merged = remap_attachment_urls(merged, self._install_attachments(bundle, merged))
                self.projects.save_project(scope_name, merged, revive_deleted=True)
                applied.append(scope_name)

            # Workspace merges stage the full source sidebar layout. Apply it for
            # every staged scope — not only content-selected ones — so folders
            # still land when unchanged scopes stay unchecked by default.
            manifest = bundle.get("manifest") or {}
            is_workspace_merge = bool(manifest.get("sourceProfile"))
            layout_scopes = (
                list(bundle["scopes"].keys())
                if is_workspace_merge
                else applied
            )

            if layout_scopes and bundle.get("scopeLayout") is not None:
                paths = get_profile_paths()
                layout_service = ScopeLayoutService(paths)
                all_names = [row["name"] for row in self.projects.list_projects()]
                current_layout = layout_service.load_layout(all_names)
                merged_layout = merge_bundle_layout(
                    current_layout,
                    bundle["scopeLayout"],
                    layout_scopes,
                    all_names,
                )
                layout_service.save_layout(merged_layout, all_names)
                layout_applied = True
                folder_count = sum(
                    1
                    for node in (merged_layout.get("tree") or [])
                    if isinstance(node, dict) and node.get("type") == "folder"
                )
        finally:
            shutil.rmtree(root, ignore_errors=True)

        return {
            "applied": applied,
            "count": len(applied),
            "layoutApplied": layout_applied,
            "folderCount": folder_count,
        }

    def _install_attachments(self, bundle: dict, payload: dict) -> dict[str, str]:
        needed = collect_attachment_filenames(payload)
        url_map: dict[str, str] = {}
        attachments_root = get_profile_paths().attachments_dir
        os.makedirs(attachments_root, exist_ok=True)
        for filename in needed:
            safe_name = _safe_entry_name(filename)
            if not safe_name:
                continue
            src = bundle["attachments"].get(safe_name)
            if not src or not os.path.isfile(src):
                continue
            dest = _resolve_under(attachments_root, safe_name)
            if not os.path.isfile(dest):
                shutil.copy2(src, dest)
            url_map[safe_name] = f"/api/attachments/{safe_name}"
        return url_map

    def _scope_has_selection(self, scope_name: str, selected: set[str]) -> bool:
        prefix = f"scope:{scope_name}/"
        return any(item == f"scope:{scope_name}" or item.startswith(prefix) for item in selected)

    def _merge_scope(
        self,
        scope_name: str,
        local: dict | None,
        incoming: dict,
        selected: set[str],
    ) -> dict:
        scope_key = f"scope:{scope_name}"
        if scope_key in selected:
            result = copy.deepcopy(incoming)
            result.setdefault("meta", {})["name"] = scope_name
            return result

        result = copy.deepcopy(local) if local else {
            "meta": {"name": scope_name, "description": ""},
            "overview": {"nodes": [], "edges": []},
            "subProjects": {},
        }
        result.setdefault("meta", {})["name"] = scope_name

        if f"{scope_key}/meta" in selected:
            for key in META_KEYS:
                if key in (incoming.get("meta") or {}):
                    result["meta"][key] = incoming["meta"][key]

        result["overview"] = self._merge_graph_part(
            scope_name, "overview", result.get("overview"), incoming.get("overview"), selected,
        )

        merged_modules: dict[str, dict] = copy.deepcopy(result.get("subProjects") or {})
        incoming_modules = incoming.get("subProjects") or {}
        all_slugs = set(merged_modules) | set(incoming_modules)

        for slug in sorted(all_slugs):
            module_key = f"{scope_key}/module:{slug}"
            local_mod = merged_modules.get(slug)
            incoming_mod = incoming_modules.get(slug)

            if module_key in selected:
                if incoming_mod:
                    merged_modules[slug] = copy.deepcopy(incoming_mod)
                elif local_mod and f"{module_key}" in selected:
                    merged_modules.pop(slug, None)
                continue

            if not incoming_mod:
                continue
            if not local_mod:
                if self._module_has_selection(scope_name, slug, selected):
                    merged_modules[slug] = copy.deepcopy(incoming_mod)
                continue

            merged_modules[slug] = self._merge_graph_part(
                scope_name, f"module:{slug}", local_mod, incoming_mod, selected,
            )

        result["subProjects"] = merged_modules
        return result

    def _module_has_selection(self, scope_name: str, slug: str, selected: set[str]) -> bool:
        prefix = f"scope:{scope_name}/module:{slug}/"
        return any(item.startswith(prefix) for item in selected)

    def _merge_graph_part(
        self,
        scope_name: str,
        part_path: str,
        local: dict | None,
        incoming: dict | None,
        selected: set[str],
    ) -> dict:
        local = local or {"nodes": [], "edges": [], "groups": [], "groupEdges": []}
        incoming = incoming or {"nodes": [], "edges": [], "groups": [], "groupEdges": []}
        prefix = f"scope:{scope_name}/{part_path}"

        if f"{prefix}" in selected:
            return copy.deepcopy(incoming)

        local_nodes = {n.get("id"): n for n in local.get("nodes") or [] if n.get("id")}
        incoming_nodes = {n.get("id"): n for n in incoming.get("nodes") or [] if n.get("id")}
        merged_nodes: dict[str, dict] = {}

        for node_id, node in local_nodes.items():
            key = f"{prefix}/node:{node_id}"
            if key in selected and node_id in incoming_nodes:
                merged_nodes[node_id] = copy.deepcopy(incoming_nodes[node_id])
            else:
                merged_nodes[node_id] = copy.deepcopy(node)

        for node_id, node in incoming_nodes.items():
            key = f"{prefix}/node:{node_id}"
            if node_id not in merged_nodes and key in selected:
                merged_nodes[node_id] = copy.deepcopy(node)

        local_edges = {e.get("id"): e for e in local.get("edges") or [] if e.get("id")}
        incoming_edges = {e.get("id"): e for e in incoming.get("edges") or [] if e.get("id")}
        merged_edges: dict[str, dict] = {}

        for edge_id, edge in local_edges.items():
            key = f"{prefix}/edge:{edge_id}"
            if key in selected and edge_id in incoming_edges:
                merged_edges[edge_id] = copy.deepcopy(incoming_edges[edge_id])
            else:
                merged_edges[edge_id] = copy.deepcopy(edge)

        for edge_id, edge in incoming_edges.items():
            key = f"{prefix}/edge:{edge_id}"
            if edge_id not in merged_edges and key in selected:
                merged_edges[edge_id] = copy.deepcopy(edge)

        merged_groups = self._merge_groups(
            prefix, local.get("groups") or [], incoming.get("groups") or [], selected,
        )
        merged_group_edges = self._merge_group_edges(
            prefix,
            local.get("groupEdges") or [],
            incoming.get("groupEdges") or [],
            selected,
        )
        return {
            "nodes": list(merged_nodes.values()),
            "edges": list(merged_edges.values()),
            "groups": merged_groups,
            "groupEdges": merged_group_edges,
        }

    def _merge_groups(
        self,
        prefix: str,
        local_groups: list[dict],
        incoming_groups: list[dict],
        selected: set[str],
    ) -> list[dict]:
        if f"{prefix}" in selected:
            return copy.deepcopy(incoming_groups)

        local_map = {g.get("id"): g for g in local_groups if g.get("id")}
        incoming_map = {g.get("id"): g for g in incoming_groups if g.get("id")}
        merged: dict[str, dict] = {}

        for group_id, group in local_map.items():
            key = f"{prefix}/group:{group_id}"
            if key in selected and group_id in incoming_map:
                merged[group_id] = copy.deepcopy(incoming_map[group_id])
            else:
                merged[group_id] = copy.deepcopy(group)

        for group_id, group in incoming_map.items():
            key = f"{prefix}/group:{group_id}"
            if group_id not in merged and key in selected:
                merged[group_id] = copy.deepcopy(group)

        return list(merged.values())

    def _merge_group_edges(
        self,
        prefix: str,
        local_edges: list[dict],
        incoming_edges: list[dict],
        selected: set[str],
    ) -> list[dict]:
        if f"{prefix}" in selected:
            return copy.deepcopy(incoming_edges)

        local_map = {e.get("id"): e for e in local_edges if e.get("id")}
        incoming_map = {e.get("id"): e for e in incoming_edges if e.get("id")}
        merged: dict[str, dict] = {}

        for edge_id, edge in local_map.items():
            key = f"{prefix}/group-edge:{edge_id}"
            if key in selected and edge_id in incoming_map:
                merged[edge_id] = copy.deepcopy(incoming_map[edge_id])
            else:
                merged[edge_id] = copy.deepcopy(edge)

        for edge_id, edge in incoming_map.items():
            key = f"{prefix}/group-edge:{edge_id}"
            if edge_id not in merged and key in selected:
                merged[edge_id] = copy.deepcopy(edge)

        return list(merged.values())

    def _canonical_group_edge(self, edge: dict) -> dict:
        dependency = edge.get("dependency") or "required"
        if dependency not in _VALID_DEPENDENCIES:
            dependency = "required"
        return {
            "from": edge.get("from"),
            "to": edge.get("to"),
            "dependency": dependency,
        }

    def _group_edge_changed(self, local: dict, incoming: dict) -> bool:
        return _stable(self._canonical_group_edge(local)) != _stable(self._canonical_group_edge(incoming))

    def _canonical_group(self, group: dict) -> dict:
        return {
            "title": _normalize_text(group.get("title")) or "Group",
            "color": group.get("color") or "#0d9488",
            "nodeIds": sorted(group.get("nodeIds") or []),
        }

    def _group_changed(self, local: dict, incoming: dict) -> bool:
        return _stable(self._canonical_group(local)) != _stable(self._canonical_group(incoming))

    def _build_diff_tree(self, incoming_scopes: dict[str, dict]) -> list[dict]:
        tree: list[dict] = []
        for scope_name in sorted(incoming_scopes):
            incoming = incoming_scopes[scope_name]
            row = self.projects.db.get_project(scope_name)
            local = normalize_project(self.projects.load_project(scope_name)) if row else None
            tree.append(self._diff_scope(scope_name, local, incoming))
        return tree

    def _diff_scope(self, scope_name: str, local: dict | None, incoming: dict) -> dict:
        scope_key = f"scope:{scope_name}"
        if not local:
            return {
                "id": scope_key,
                "type": "scope",
                "name": scope_name,
                "label": scope_name,
                "status": "new",
                "checked": True,
                "children": self._new_scope_children(scope_name, incoming),
            }

        children: list[dict] = []
        status = "unchanged"

        meta_changes = [
            key for key in META_KEYS
            if _canonical_meta_value(key, (local.get("meta") or {}).get(key))
            != _canonical_meta_value(key, (incoming.get("meta") or {}).get(key))
        ]
        if meta_changes:
            status = "modified"
            children.append({
                "id": f"{scope_key}/meta",
                "type": "meta",
                "label": "Scope settings",
                "status": "modified",
                "checked": True,
                "detail": ", ".join(meta_changes),
            })
        else:
            children.append({
                "id": f"{scope_key}/meta",
                "type": "meta",
                "label": "Scope settings",
                "status": "unchanged",
                "checked": False,
            })

        overview_child = self._diff_graph(
            scope_name, "overview", "Test modules overview",
            local.get("overview"), incoming.get("overview"),
        )
        if overview_child:
            if overview_child["status"] != "unchanged":
                status = "modified"
            children.append(overview_child)

        local_modules = local.get("subProjects") or {}
        incoming_modules = incoming.get("subProjects") or {}
        all_slugs = sorted(set(local_modules) | set(incoming_modules))

        for slug in all_slugs:
            local_mod = local_modules.get(slug)
            incoming_mod = incoming_modules.get(slug)
            mod_label = (
                (incoming_mod or local_mod or {}).get("meta", {}).get("label")
                or slug
            )
            if not local_mod and incoming_mod:
                status = "modified"
                children.append({
                    "id": f"{scope_key}/module:{slug}",
                    "type": "module",
                    "slug": slug,
                    "label": f"Module: {mod_label}",
                    "status": "new",
                    "checked": True,
                    "children": self._new_module_children(scope_name, slug, incoming_mod),
                })
                continue
            if local_mod and not incoming_mod:
                status = "modified"
                children.append({
                    "id": f"{scope_key}/module:{slug}",
                    "type": "module",
                    "slug": slug,
                    "label": f"Module: {mod_label}",
                    "status": "deleted",
                    "checked": False,
                    "detail": "Present locally, missing in bundle",
                })
                continue

            mod_child = self._diff_graph(
                scope_name, f"module:{slug}", f"Module: {mod_label}",
                local_mod, incoming_mod,
            )
            if mod_child:
                if mod_child["status"] != "unchanged":
                    status = "modified"
                children.append(mod_child)

        return {
            "id": scope_key,
            "type": "scope",
            "name": scope_name,
            "label": scope_name,
            "status": status,
            "checked": status != "unchanged",
            "children": children,
        }

    def _new_scope_children(self, scope_name: str, incoming: dict) -> list[dict]:
        children: list[dict] = []
        children.append({
            "id": f"scope:{scope_name}/meta",
            "type": "meta",
            "label": "Scope settings",
            "status": "new",
            "checked": True,
        })
        overview = incoming.get("overview") or {"nodes": [], "edges": []}
        children.append(self._new_graph_tree(scope_name, "overview", "Test modules overview", overview))
        for slug, module in sorted((incoming.get("subProjects") or {}).items()):
            label = module.get("meta", {}).get("label") or slug
            children.append(self._new_graph_tree(scope_name, f"module:{slug}", f"Module: {label}", module))
        return children

    def _new_module_children(self, scope_name: str, slug: str, module: dict) -> list[dict]:
        return self._new_graph_tree(scope_name, f"module:{slug}", "Steps", module).get("children", [])

    def _new_graph_tree(self, scope_name: str, part_path: str, label: str, graph: dict) -> dict:
        prefix = f"scope:{scope_name}/{part_path}"
        node_children = [
            {
                "id": f"{prefix}/node:{node.get('id')}",
                "type": "node",
                "label": node.get("label") or node.get("id"),
                "status": "new",
                "checked": True,
                "detail": _node_diff_detail(node),
            }
            for node in graph.get("nodes") or []
            if node.get("id")
        ]
        edge_children = [
            {
                "id": f"{prefix}/edge:{edge.get('id')}",
                "type": "edge",
                "label": f"{edge.get('from')} → {edge.get('to')}",
                "status": "new",
                "checked": True,
                "detail": edge.get("dependency", "required"),
            }
            for edge in graph.get("edges") or []
            if edge.get("id")
        ]
        member_label = "module(s)" if part_path == "overview" else "step(s)"
        group_children = [
            {
                "id": f"{prefix}/group:{group.get('id')}",
                "type": "group",
                "label": f"Group: {group.get('title') or group.get('id')}",
                "status": "new",
                "checked": True,
                "detail": f"{len(group.get('nodeIds') or [])} {member_label}",
            }
            for group in graph.get("groups") or []
            if group.get("id")
        ]
        group_edge_children = [
            {
                "id": f"{prefix}/group-edge:{edge.get('id')}",
                "type": "group-edge",
                "label": f"{edge.get('from')} → {edge.get('to')}",
                "status": "new",
                "checked": True,
                "detail": edge.get("dependency", "required"),
            }
            for edge in graph.get("groupEdges") or []
            if edge.get("id")
        ]
        return {
            "id": prefix,
            "type": "overview" if part_path == "overview" else "module",
            "label": label,
            "status": "new",
            "checked": True,
            "children": node_children + edge_children + group_children + group_edge_children,
        }

    def _diff_graph(
        self,
        scope_name: str,
        part_path: str,
        label: str,
        local: dict | None,
        incoming: dict | None,
    ) -> dict | None:
        local = local or {"nodes": [], "edges": [], "groups": [], "groupEdges": []}
        incoming = incoming or {"nodes": [], "edges": [], "groups": [], "groupEdges": []}
        prefix = f"scope:{scope_name}/{part_path}"

        local_nodes = {n.get("id"): n for n in local.get("nodes") or [] if n.get("id")}
        incoming_nodes = {n.get("id"): n for n in incoming.get("nodes") or [] if n.get("id")}
        local_edges = {e.get("id"): e for e in local.get("edges") or [] if e.get("id")}
        incoming_edges = {e.get("id"): e for e in incoming.get("edges") or [] if e.get("id")}

        children: list[dict] = []
        any_change = False

        for node_id in sorted(set(local_nodes) | set(incoming_nodes)):
            local_node = local_nodes.get(node_id)
            incoming_node = incoming_nodes.get(node_id)
            if not local_node and incoming_node:
                any_change = True
                children.append({
                    "id": f"{prefix}/node:{node_id}",
                    "type": "node",
                    "label": incoming_node.get("label") or node_id,
                    "status": "new",
                    "checked": True,
                    "detail": _node_diff_detail(incoming_node),
                })
            elif local_node and not incoming_node:
                any_change = True
                children.append({
                    "id": f"{prefix}/node:{node_id}",
                    "type": "node",
                    "label": local_node.get("label") or node_id,
                    "status": "deleted",
                    "checked": False,
                    "detail": "Missing in bundle",
                })
            elif self._node_changed(local_node, incoming_node):
                any_change = True
                children.append({
                    "id": f"{prefix}/node:{node_id}",
                    "type": "node",
                    "label": incoming_node.get("label") or node_id,
                    "status": "modified",
                    "checked": True,
                    "detail": self._node_change_summary(local_node, incoming_node),
                })
            else:
                children.append({
                    "id": f"{prefix}/node:{node_id}",
                    "type": "node",
                    "label": incoming_node.get("label") or node_id,
                    "status": "unchanged",
                    "checked": False,
                    "detail": _node_diff_detail(incoming_node),
                })

        for edge_id in sorted(set(local_edges) | set(incoming_edges)):
            local_edge = local_edges.get(edge_id)
            incoming_edge = incoming_edges.get(edge_id)
            if not local_edge and incoming_edge:
                any_change = True
                children.append({
                    "id": f"{prefix}/edge:{edge_id}",
                    "type": "edge",
                    "label": f"{incoming_edge.get('from')} → {incoming_edge.get('to')}",
                    "status": "new",
                    "checked": True,
                    "detail": incoming_edge.get("dependency", "required"),
                })
            elif local_edge and not incoming_edge:
                any_change = True
                children.append({
                    "id": f"{prefix}/edge:{edge_id}",
                    "type": "edge",
                    "label": f"{local_edge.get('from')} → {local_edge.get('to')}",
                    "status": "deleted",
                    "checked": False,
                    "detail": "Missing in bundle",
                })
            elif self._edge_changed(local_edge, incoming_edge):
                any_change = True
                children.append({
                    "id": f"{prefix}/edge:{edge_id}",
                    "type": "edge",
                    "label": f"{incoming_edge.get('from')} → {incoming_edge.get('to')}",
                    "status": "modified",
                    "checked": True,
                    "detail": incoming_edge.get("dependency", "required"),
                })
            else:
                children.append({
                    "id": f"{prefix}/edge:{edge_id}",
                    "type": "edge",
                    "label": f"{incoming_edge.get('from')} → {incoming_edge.get('to')}",
                    "status": "unchanged",
                    "checked": False,
                    "detail": incoming_edge.get("dependency", "required"),
                })

        local_groups = {g.get("id"): g for g in local.get("groups") or [] if g.get("id")}
        incoming_groups = {g.get("id"): g for g in incoming.get("groups") or [] if g.get("id")}
        member_label = "module(s)" if part_path == "overview" else "step(s)"

        for group_id in sorted(set(local_groups) | set(incoming_groups)):
            local_group = local_groups.get(group_id)
            incoming_group = incoming_groups.get(group_id)
            if not local_group and incoming_group:
                any_change = True
                children.append({
                    "id": f"{prefix}/group:{group_id}",
                    "type": "group",
                    "label": f"Group: {incoming_group.get('title') or group_id}",
                    "status": "new",
                    "checked": True,
                    "detail": f"{len(incoming_group.get('nodeIds') or [])} {member_label}",
                })
            elif local_group and not incoming_group:
                any_change = True
                children.append({
                    "id": f"{prefix}/group:{group_id}",
                    "type": "group",
                    "label": f"Group: {local_group.get('title') or group_id}",
                    "status": "deleted",
                    "checked": False,
                    "detail": "Missing in bundle",
                })
            elif self._group_changed(local_group, incoming_group):
                any_change = True
                children.append({
                    "id": f"{prefix}/group:{group_id}",
                    "type": "group",
                    "label": f"Group: {incoming_group.get('title') or group_id}",
                    "status": "modified",
                    "checked": True,
                    "detail": incoming_group.get("color") or "",
                })
            else:
                children.append({
                    "id": f"{prefix}/group:{group_id}",
                    "type": "group",
                    "label": f"Group: {incoming_group.get('title') or group_id}",
                    "status": "unchanged",
                    "checked": False,
                    "detail": f"{len(incoming_group.get('nodeIds') or [])} {member_label}",
                })

        local_group_edges = {e.get("id"): e for e in local.get("groupEdges") or [] if e.get("id")}
        incoming_group_edges = {e.get("id"): e for e in incoming.get("groupEdges") or [] if e.get("id")}

        for edge_id in sorted(set(local_group_edges) | set(incoming_group_edges)):
            local_edge = local_group_edges.get(edge_id)
            incoming_edge = incoming_group_edges.get(edge_id)
            if not local_edge and incoming_edge:
                any_change = True
                children.append({
                    "id": f"{prefix}/group-edge:{edge_id}",
                    "type": "group-edge",
                    "label": f"{incoming_edge.get('from')} → {incoming_edge.get('to')}",
                    "status": "new",
                    "checked": True,
                    "detail": incoming_edge.get("dependency", "required"),
                })
            elif local_edge and not incoming_edge:
                any_change = True
                children.append({
                    "id": f"{prefix}/group-edge:{edge_id}",
                    "type": "group-edge",
                    "label": f"{local_edge.get('from')} → {local_edge.get('to')}",
                    "status": "deleted",
                    "checked": False,
                    "detail": "Missing in bundle",
                })
            elif self._group_edge_changed(local_edge, incoming_edge):
                any_change = True
                children.append({
                    "id": f"{prefix}/group-edge:{edge_id}",
                    "type": "group-edge",
                    "label": f"{incoming_edge.get('from')} → {incoming_edge.get('to')}",
                    "status": "modified",
                    "checked": True,
                    "detail": incoming_edge.get("dependency", "required"),
                })
            else:
                children.append({
                    "id": f"{prefix}/group-edge:{edge_id}",
                    "type": "group-edge",
                    "label": f"{incoming_edge.get('from')} → {incoming_edge.get('to')}",
                    "status": "unchanged",
                    "checked": False,
                    "detail": incoming_edge.get("dependency", "required"),
                })

        return {
            "id": prefix,
            "type": "overview" if part_path == "overview" else "module",
            "label": label,
            "status": "modified" if any_change else "unchanged",
            "checked": any_change,
            "children": children,
        }

    def _node_changed(self, local: dict, incoming: dict) -> bool:
        return _stable(_canonical_node(local)) != _stable(_canonical_node(incoming))

    def _edge_changed(self, local: dict, incoming: dict) -> bool:
        return _stable(_canonical_edge(local)) != _stable(_canonical_edge(incoming))

    def _node_change_summary(self, local: dict, incoming: dict) -> str:
        local_canon = _canonical_node(local)
        incoming_canon = _canonical_node(incoming)
        if local.get("type") == "output" or incoming.get("type") == "output":
            if local_canon.get("targets") != incoming_canon.get("targets"):
                return f"exit links → {_format_output_targets(incoming_canon.get('targets') or [])}"
        parts = [key for key in local_canon if local_canon.get(key) != incoming_canon.get(key)]
        return ", ".join(parts[:4]) + ("…" if len(parts) > 4 else "")
