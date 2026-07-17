"""HTTP routes for SQLite backup list, create, and download."""

from flask import Blueprint, jsonify, request, send_file

from backend.runtime import get_profile_paths
from backend.services.backup_service import create_backup, list_backups_page, resolve_backup_path

backup_bp = Blueprint("backup", __name__, url_prefix="/api/backup")


@backup_bp.route("", methods=["GET"])
def get_backups():
    """`GET /api/backup` — paginated backup list (`page`, `pageSize`, date filters)."""
    paths = get_profile_paths()
    page = request.args.get("page", 1, type=int)
    page_size = request.args.get("pageSize", 5, type=int)
    on_date = request.args.get("date")
    date_from = request.args.get("dateFrom")
    date_to = request.args.get("dateTo")
    payload = list_backups_page(
        paths,
        page=page,
        page_size=page_size,
        on_date=on_date,
        date_from=date_from,
        date_to=date_to,
    )
    return jsonify({"status": "success", **payload})


@backup_bp.route("", methods=["POST"])
def post_backup():
    """`POST /api/backup` — create a SQLite backup now."""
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
        **list_backups_page(paths),
    })


@backup_bp.route("/download/<filename>", methods=["GET"])
def download_backup(filename: str):
    """`GET /api/backup/download/<filename>` — download a `.db` backup file."""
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
