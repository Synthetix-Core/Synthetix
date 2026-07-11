from flask import Blueprint, jsonify, send_file

from backend.runtime import get_profile_paths
from backend.services.backup_service import create_backup, list_backups, resolve_backup_path

backup_bp = Blueprint("backup", __name__, url_prefix="/api/backup")


@backup_bp.route("", methods=["GET"])
def get_backups():
    paths = get_profile_paths()
    return jsonify({"status": "success", "backups": list_backups(paths)})


@backup_bp.route("", methods=["POST"])
def post_backup():
    paths = get_profile_paths()
    created = create_backup(paths, force=True)
    if not created:
        return jsonify({
            "status": "error",
            "message": "Could not create backup. Is the database available?",
        }), 400
    return jsonify({
        "status": "success",
        "filename": created.split("\\")[-1].split("/")[-1],
        "backups": list_backups(paths),
    })


@backup_bp.route("/download/<filename>", methods=["GET"])
def download_backup(filename: str):
    paths = get_profile_paths()
    path = resolve_backup_path(paths, filename)
    if not path:
        return jsonify({"status": "error", "message": "Backup not found."}), 404
    return send_file(
        path,
        mimetype="application/x-sqlite3",
        as_attachment=True,
        download_name=path.name,
        max_age=0,
    )
