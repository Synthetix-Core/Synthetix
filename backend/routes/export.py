"""HTTP routes for Excel, automation export, and team bundle import/export."""

from flask import Blueprint, Response, jsonify, request

import logging

from backend.logging_config import log_action
from backend.runtime import get_active_profile_name
from backend.services.automation_export_service import AutomationExportService
from backend.services.bundle_service import BundleExportService, BundleImportService
from backend.services.export_service import ExportService
from backend.services.import_service import ImportService

export_bp = Blueprint("export", __name__, url_prefix="/api/export")
logger = logging.getLogger("data_game")
export_service = ExportService()
import_service = ImportService()
automation_service = AutomationExportService()
bundle_export_service = BundleExportService()
bundle_import_service = BundleImportService()


@export_bp.route("/excel", methods=["POST"])
def export_excel():
    """`POST /api/export/excel` — download a styled Excel workbook.

    Body: `{\"scopes\": [\"name\", ...], \"options\": {}}`.
    """
    body = request.get_json(force=True) or {}
    scopes = body.get("scopes") or []
    options = body.get("options") or {}

    if not isinstance(scopes, list) or not scopes:
        return jsonify({
            "status": "error",
            "message": "Select at least one test scope to export.",
        }), 400

    try:
        payload, filename = export_service.export_excel(scopes, options)
        log_action(logger, "Export Excel", scopes=len(scopes), filename=filename)
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500

    return Response(
        payload,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@export_bp.route("/excel/import", methods=["POST"])
def import_excel():
    """`POST /api/export/excel/import` — multipart `file` + optional `mode` (`merge`|`replace`)."""
    upload = request.files.get("file")
    if not upload:
        return jsonify({"status": "error", "message": "No Excel file uploaded."}), 400

    mode = request.form.get("mode", "merge")
    if mode not in {"merge", "replace"}:
        mode = "merge"

    try:
        results = import_service.import_excel(upload.read(), mode=mode)
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500

    return jsonify({"status": "success", "imported": results})


@export_bp.route("/automation", methods=["POST"])
def export_automation():
    """`POST /api/export/automation` — automation JSON/ZIP (`format`: `json`|`zip`)."""
    body = request.get_json(force=True) or {}
    scopes = body.get("scopes") or []
    fmt = body.get("format") or "json"

    if not isinstance(scopes, list) or not scopes:
        return jsonify({
            "status": "error",
            "message": "Select at least one test scope to export.",
        }), 400

    try:
        payload, filename, mime = automation_service.export(scopes, fmt)
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500

    return Response(
        payload,
        mimetype=mime,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@export_bp.route("/bundle", methods=["POST"])
def export_bundle():
    """`POST /api/export/bundle` — team bundle ZIP (`scopes` optional list or null = all)."""
    body = request.get_json(force=True) or {}
    scopes = body.get("scopes")
    if scopes is not None and not isinstance(scopes, list):
        scopes = None

    try:
        payload, filename = bundle_export_service.export_bundle(scopes)
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500

    return Response(
        payload,
        mimetype="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@export_bp.route("/bundle/preview", methods=["POST"])
def preview_bundle():
    """`POST /api/export/bundle/preview` — multipart ZIP → diff tree + `bundleId`."""
    upload = request.files.get("file")
    if not upload:
        return jsonify({"status": "error", "message": "No bundle file uploaded."}), 400

    try:
        preview = bundle_import_service.preview_bundle(upload.read())
        log_action(
            logger,
            "Bundle import preview",
            scope_count=preview.get("scopeCount"),
            new=preview.get("summary", {}).get("new"),
            modified=preview.get("summary", {}).get("modified"),
        )
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500

    return jsonify({"status": "success", **preview})


@export_bp.route("/bundle/apply", methods=["POST"])
def apply_bundle():
    """`POST /api/export/bundle/apply` — body `bundleId` + `selectedIds` from preview."""
    body = request.get_json(force=True) or {}
    bundle_id = body.get("bundleId")
    selected_ids = body.get("selectedIds") or []

    if not bundle_id:
        return jsonify({"status": "error", "message": "Missing bundle session id."}), 400
    if not isinstance(selected_ids, list):
        return jsonify({"status": "error", "message": "selectedIds must be an array."}), 400

    try:
        result = bundle_import_service.apply_bundle(bundle_id, selected_ids)
        log_action(
            logger,
            "Bundle import apply",
            applied=result.get("count"),
            selected=len(selected_ids),
        )
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500

    return jsonify({"status": "success", **result})
