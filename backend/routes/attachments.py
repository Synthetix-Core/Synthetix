"""HTTP routes for screenshot / attachment upload and download."""

import logging
import mimetypes

from flask import Blueprint, jsonify, request, send_file

from backend.logging_config import log_action
from backend.profile_context import build_profile_paths, normalize_profile_name
from backend.runtime import get_attachment_service
from backend.services.attachment_service import AttachmentService

logger = logging.getLogger("data_game")
attachments_bp = Blueprint("attachments", __name__, url_prefix="/api/attachments")


@attachments_bp.route("", methods=["POST"])
def upload_attachment():
    """`POST /api/attachments` — multipart `file` upload (screenshot / image)."""
    upload = request.files.get("file")
    try:
        meta = get_attachment_service().save_upload(upload)
        log_action(logger, "Upload attachment", filename=meta.get("filename"))
        return jsonify({"status": "success", **meta})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except OSError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500


@attachments_bp.route("/<filename>", methods=["GET"])
def get_attachment(filename):
    """`GET /api/attachments/<filename>` — serve an attachment (optional `?profile=`)."""
    profile_query = request.args.get("profile")
    if profile_query:
        paths = build_profile_paths(normalize_profile_name(profile_query))
        path = AttachmentService(paths.attachments_dir).resolve_path(filename)
    else:
        path = get_attachment_service().resolve_path(filename)

    if not path:
        return jsonify({"status": "error", "message": "Attachment not found."}), 404

    mime, _ = mimetypes.guess_type(path)
    return send_file(path, mimetype=mime or "application/octet-stream")
