"""Flask application factory — registers API blueprints and static UI routes."""

import os

from flask import Flask, request, send_from_directory

from backend.config import FRONTEND_DIR, VERSION
from backend.logging_config import configure_logging, register_request_logging
from backend.routes.attachments import attachments_bp
from backend.routes.backup import backup_bp
from backend.routes.export import export_bp
from backend.routes.projects import projects_bp
from backend.routes.workspace import workspace_bp
from backend.routes.xray import xray_bp
from backend.routes.jira import jira_bp


def create_app() -> Flask:
    """Build and return the Synthetix Flask app (API + frontend static files)."""

    logger = configure_logging()
    app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path="")
    app.register_blueprint(projects_bp)
    app.register_blueprint(export_bp)
    app.register_blueprint(backup_bp)
    app.register_blueprint(attachments_bp)
    app.register_blueprint(workspace_bp)
    app.register_blueprint(xray_bp)
    app.register_blueprint(jira_bp)
    register_request_logging(app, logger)

    @app.after_request
    def disable_frontend_cache(response):
        path = request.path.lower()
        if path.endswith((".js", ".css", ".html", ".svg")) or path in {"/", "/read.html", "/settings.html"}:
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
        return response

    @app.route("/")
    def index():
        return send_from_directory(FRONTEND_DIR, "index.html")

    @app.route("/read.html")
    def read_page():
        return send_from_directory(FRONTEND_DIR, "read.html")

    @app.route("/settings.html")
    def settings_page():
        return send_from_directory(FRONTEND_DIR, "settings.html")

    @app.route("/api/version", methods=["GET"])
    def app_version():
        from flask import jsonify
        return jsonify({"version": VERSION})

    logger.info("Synthetix Platform app ready (frontend=%s, version=%s)", FRONTEND_DIR, VERSION)
    return app
