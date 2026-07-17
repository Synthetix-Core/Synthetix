"""Workspace profile API — list/create/delete profiles, merge preview, scope layout."""

import logging

from flask import Blueprint, jsonify, request

from backend.db.database import Database
from backend.logging_config import log_action
from backend.profile_context import (
    build_profile_paths,
    create_workspace_profile,
    delete_workspace_profile,
    list_workspace_profiles,
    normalize_profile_name,
)
from backend.runtime import clear_profile_cache, get_active_profile_name, get_profile_paths
from backend.services.bundle_service import BundleImportService
from backend.services.project_service import ProjectService
from backend.services.scope_layout_service import ScopeLayoutService

logger = logging.getLogger("data_game")
workspace_bp = Blueprint("workspace", __name__, url_prefix="/api/workspace")
bundle_import_service = BundleImportService()


@workspace_bp.route("/profiles", methods=["GET"])
def list_profiles():
    """`GET /api/workspace/profiles` — list profiles, active name, and fixed-data-dir flag."""
    active = get_active_profile_name()
    profiles = list_workspace_profiles()
    log_action(logger, "List workspaces", count=len(profiles), active=active)
    return jsonify({
        "active": active,
        "profiles": profiles,
        "fixedDataDir": bool(__import__("os").environ.get("QA_GRAPH_DATA_DIR") or __import__("os").environ.get("QA_GRAPH_DB")),
    })


@workspace_bp.route("/profiles", methods=["POST"])
def create_profile():
    """`POST /api/workspace/profiles` — body `{\"name\": \"qa_alice\"}`."""
    body = request.get_json(force=True) or {}
    name = (body.get("name") or "").strip()
    if not name:
        return jsonify({"status": "error", "message": "Profile name is required."}), 400
    try:
        paths = create_workspace_profile(name)
        log_action(logger, "Create workspace", name=paths.profile)
        return jsonify({
            "status": "success",
            "profile": {
                "name": paths.profile,
                "label": paths.profile,
                "dataDir": paths.data_dir,
                "hasDatabase": False,
            },
        })
    except ValueError as exc:
        log_action(logger, "Create workspace rejected", name=name, reason=str(exc))
        return jsonify({"status": "error", "message": str(exc)}), 400


@workspace_bp.route("/profiles/<name>", methods=["DELETE"])
def delete_profile(name: str):
    """`DELETE /api/workspace/profiles/<name>` — cannot delete `default` or the active profile."""
    profile = (name or "").strip()
    active = get_active_profile_name()
    if profile == "default":
        return jsonify({
            "status": "error",
            "message": "The default workspace cannot be deleted.",
        }), 400
    if profile == active:
        return jsonify({
            "status": "error",
            "message": "Switch to another workspace before deleting this one.",
        }), 400

    try:
        paths = delete_workspace_profile(profile)
        clear_profile_cache(profile)
        log_action(logger, "Delete workspace", name=paths.profile)
        return jsonify({
            "status": "success",
            "deleted": paths.profile,
        })
    except ValueError as exc:
        log_action(logger, "Delete workspace rejected", name=profile, reason=str(exc))
        return jsonify({"status": "error", "message": str(exc)}), 400
    except OSError as exc:
        logger.exception(
            "[workspace=%s] Delete workspace failed for %r: %s",
            active,
            profile,
            exc,
        )
        return jsonify({"status": "error", "message": str(exc)}), 500


@workspace_bp.route("/active", methods=["GET"])
def active_profile():
    """`GET /api/workspace/active` — active profile name and filesystem paths."""
    paths = get_profile_paths()
    return jsonify({
        "profile": paths.profile,
        "dataDir": paths.data_dir,
        "databasePath": paths.database_path,
        "attachmentsDir": paths.attachments_dir,
    })


@workspace_bp.route("/profiles/<name>/scopes", methods=["GET"])
def list_profile_scopes(name: str):
    """`GET /api/workspace/profiles/<name>/scopes` — list scopes in another profile."""
    try:
        profile = normalize_profile_name(name)
        paths = build_profile_paths(profile)
        service = ProjectService(database=Database(paths), paths=paths)
        projects = service.list_projects()
        log_action(
            logger,
            "List scopes for workspace",
            source_workspace=profile,
            count=len(projects),
        )
        return jsonify(projects)
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400


@workspace_bp.route("/merge/preview", methods=["POST"])
def preview_workspace_merge():
    """`POST /api/workspace/merge/preview` — stage merge from `sourceProfile` into active workspace."""
    body = request.get_json(force=True) or {}
    source_profile = (body.get("sourceProfile") or "").strip()
    scopes = body.get("scopes")
    if scopes is not None and not isinstance(scopes, list):
        scopes = None

    try:
        preview = bundle_import_service.preview_workspace_merge(source_profile, scopes)
        log_action(
            logger,
            "Workspace merge preview",
            source=preview["sourceProfile"],
            target=preview["targetProfile"],
            scope_count=preview["scopeCount"],
            new=preview["summary"]["new"],
            modified=preview["summary"]["modified"],
        )
        return jsonify({"status": "success", **preview})
    except ValueError as exc:
        log_action(
            logger,
            "Workspace merge preview rejected",
            source=source_profile,
            reason=str(exc),
        )
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        logger.exception(
            "[workspace=%s] Workspace merge preview failed: %s",
            get_active_profile_name(),
            exc,
        )
        return jsonify({"status": "error", "message": str(exc)}), 500


@workspace_bp.route("/scope-layout", methods=["GET"])
def get_scope_layout():
    """`GET /api/workspace/scope-layout` — sidebar folders / order for the active workspace."""
    paths = get_profile_paths()
    service = ProjectService(database=Database(paths), paths=paths)
    layout_service = ScopeLayoutService(paths)
    scope_names = [project["name"] for project in service.list_projects()]
    layout = layout_service.load_layout(scope_names)
    return jsonify({"status": "success", "layout": layout})


@workspace_bp.route("/scope-layout", methods=["PUT"])
def save_scope_layout():
    """`PUT /api/workspace/scope-layout` — body `{\"layout\": {...}}`."""
    body = request.get_json(force=True) or {}
    layout = body.get("layout")
    if not isinstance(layout, dict):
        return jsonify({"status": "error", "message": "layout object is required."}), 400

    paths = get_profile_paths()
    service = ProjectService(database=Database(paths), paths=paths)
    layout_service = ScopeLayoutService(paths)
    scope_names = [project["name"] for project in service.list_projects()]
    try:
        saved = layout_service.save_layout(layout, scope_names)
        log_action(
            logger,
            "Save scope layout",
            workspace=paths.profile,
            folder_count=sum(1 for node in saved["tree"] if node.get("type") == "folder"),
        )
        return jsonify({"status": "success", "layout": saved})
    except OSError as exc:
        logger.exception(
            "[workspace=%s] Save scope layout failed: %s",
            paths.profile,
            exc,
        )
        return jsonify({"status": "error", "message": str(exc)}), 500
