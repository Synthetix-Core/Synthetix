"""HTTP routes for Xray / Jira Cloud + Data Center integration."""

from __future__ import annotations

import logging

from flask import Blueprint, jsonify, request

from backend.logging_config import log_action
from backend.services.xray_clients import XrayApiError
from backend.services.xray_service import XrayService

xray_bp = Blueprint("xray", __name__, url_prefix="/api/xray")
logger = logging.getLogger("data_game")
xray_service = XrayService()


@xray_bp.route("/config", methods=["GET"])
def get_config():
    """`GET /api/xray/config` — public Xray settings (secrets masked)."""
    return jsonify(xray_service.get_config())


@xray_bp.route("/config", methods=["PUT"])
def put_config():
    """`PUT /api/xray/config` — save Xray connection settings for this workspace."""
    body = request.get_json(force=True) or {}
    try:
        config = xray_service.update_config(body)
        return jsonify({"status": "success", "config": config})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500


@xray_bp.route("/test-connection", methods=["POST"])
def test_connection():
    """`POST /api/xray/test-connection` — authenticate against Cloud or Jira DC."""
    try:
        result = xray_service.test_connection()
        return jsonify({"status": "success", **result})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except XrayApiError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 502
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500


@xray_bp.route("/preview", methods=["POST"])
def preview_publish():
    """`POST /api/xray/preview` — body `{\"scope\": \"name\", \"moduleSlug\": optional}`."""
    body = request.get_json(force=True) or {}
    scope = (body.get("scope") or "").strip()
    if not scope:
        return jsonify({"status": "error", "message": "scope is required."}), 400
    module_slug = (body.get("moduleSlug") or body.get("module") or "").strip() or None
    try:
        preview = xray_service.preview(scope, module_slug=module_slug)
        return jsonify({"status": "success", **preview})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except OSError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500


@xray_bp.route("/publish", methods=["POST"])
def publish_scope():
    """`POST /api/xray/publish` — publish modules as Xray Tests (one test per module).

    Body: `{\"scope\": \"name\", \"moduleSlug\": optional, \"persistKeys\": true}`.
    """
    body = request.get_json(force=True) or {}
    scope = (body.get("scope") or "").strip()
    if not scope:
        return jsonify({"status": "error", "message": "scope is required."}), 400
    persist_keys = body.get("persistKeys", True)
    module_slug = (body.get("moduleSlug") or body.get("module") or "").strip() or None
    try:
        result = xray_service.publish(scope, persist_keys=bool(persist_keys), module_slug=module_slug)
        log_action(logger, "Xray publish API", scope=scope, execution=result.get("executionKey"))
        return jsonify(result)
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except XrayApiError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 502
    except OSError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500


@xray_bp.route("/modules/sync", methods=["POST"])
def sync_module():
    """`POST /api/xray/modules/sync` — create/update one module as a single Xray Test.

    Body: `{\"scope\": \"name\", \"moduleSlug\": \"slug\"}`.
    """
    body = request.get_json(force=True) or {}
    scope = (body.get("scope") or "").strip()
    module_slug = (body.get("moduleSlug") or body.get("module") or "").strip()
    if not scope:
        return jsonify({"status": "error", "message": "scope is required."}), 400
    if not module_slug:
        return jsonify({"status": "error", "message": "moduleSlug is required."}), 400
    try:
        result = xray_service.sync_module(scope, module_slug, persist_keys=True)
        return jsonify({"status": "success", **result})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except XrayApiError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 502
    except OSError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500
