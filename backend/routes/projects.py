"""HTTP routes for test scopes (list, load, save, delete, rename)."""

import logging

from flask import Blueprint, jsonify, request

from backend.logging_config import log_action
from backend.runtime import get_active_profile_name, get_project_service

logger = logging.getLogger("data_game")
projects_bp = Blueprint("projects", __name__, url_prefix="/api/projects")


@projects_bp.route("", methods=["GET"])
def list_projects():
    """`GET /api/projects` — return all non-deleted scopes in the active workspace."""
    projects = get_project_service().list_projects()
    log_action(logger, "List scopes", count=len(projects))
    return jsonify(projects)


@projects_bp.route("/<name>", methods=["GET"])
def get_project(name):
    """`GET /api/projects/<name>` — load the full scope JSON payload."""
    try:
        data = get_project_service().load_project(name)
        log_action(logger, "Open scope", scope=name)
        return jsonify(data)
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except OSError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500


@projects_bp.route("/<name>", methods=["POST"])
def save_project(name):
    """`POST /api/projects/<name>` — save scope body.

    Query params:
        revive: `1` to revive a soft-deleted scope.
        editVerified: `1` when unlocking a complete/locked scope for edits.
    """
    try:
        revive = request.args.get("revive") == "1"
        edit_verified = request.args.get("editVerified") == "1"
        meta = get_project_service().save_project(
            name,
            request.get_json(force=True) or {},
            revive_deleted=revive,
        )
        logger.info(
            "[workspace=%s] Saved scope %r (revive=%s, editVerified=%s, verified=%s)",
            get_active_profile_name(),
            name,
            revive,
            edit_verified,
            bool(meta.get("verified")),
        )
        log_action(
            logger,
            "Save scope",
            scope=name,
            revive=revive,
            edit_verified=edit_verified,
            verified=bool(meta.get("verified")),
        )
        return jsonify({"status": "success", "meta": meta})
    except ValueError as exc:
        log_action(logger, "Save scope rejected", scope=name, reason=str(exc))
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        logger.exception("Save failed for %r (profile=%s)", name, get_active_profile_name())
        return jsonify({"status": "error", "message": str(exc)}), 500


@projects_bp.route("/<name>", methods=["DELETE"])
def delete_project(name):
    """`DELETE /api/projects/<name>` — soft-delete a test scope."""
    try:
        deleted = get_project_service().delete_project(name)
        if not deleted:
            logger.warning("Delete failed: scope %r not found (profile=%s)", name, get_active_profile_name())
            return jsonify({"status": "error", "message": "Test scope not found"}), 404
        log_action(logger, "Delete scope", scope=name)
        return jsonify({"status": "success"})
    except ValueError as exc:
        logger.warning("Delete rejected for %r (profile=%s): %s", name, get_active_profile_name(), exc)
        return jsonify({"status": "error", "message": str(exc)}), 400


@projects_bp.route("/<name>/rename", methods=["POST"])
def rename_project(name):
    """`POST /api/projects/<name>/rename` — body `{\"newName\": \"...\"}`."""
    try:
        body = request.get_json(force=True) or {}
        new_name = body.get("newName", "").strip()
        if not new_name:
            return jsonify({"status": "error", "message": "newName is required"}), 400
        meta = get_project_service().rename_project(name, new_name)
        return jsonify({"status": "success", "meta": meta})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500
