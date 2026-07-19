"""HTTP routes for Jira Cloud / Data Center (issue linking)."""

from __future__ import annotations

from flask import Blueprint, jsonify, request

from backend.services.jira_service import JiraService
from backend.services.xray_clients import XrayApiError

jira_bp = Blueprint("jira", __name__, url_prefix="/api/jira")
jira_service = JiraService()


@jira_bp.route("/config", methods=["GET"])
def get_config():
    """`GET /api/jira/config` — public Jira settings (secrets masked)."""
    return jsonify(jira_service.get_config())


@jira_bp.route("/config", methods=["PUT"])
def put_config():
    """`PUT /api/jira/config` — save Jira connection for this workspace."""
    body = request.get_json(force=True) or {}
    try:
        config = jira_service.update_config(body)
        return jsonify({"status": "success", "config": config})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500


@jira_bp.route("/test-connection", methods=["POST"])
def test_connection():
    """`POST /api/jira/test-connection` — verify Jira credentials."""
    try:
        result = jira_service.test_connection()
        return jsonify({"status": "success", **result})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except XrayApiError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 502
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500


@jira_bp.route("/issues/sync", methods=["POST"])
def sync_issue():
    """`POST /api/jira/issues/sync` — create if unlinked, update if ``jiraIssueKey`` is set."""
    body = request.get_json(force=True) or {}
    try:
        result = jira_service.sync_issue_from_node(body)
        return jsonify({"status": "success", **result})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except XrayApiError as exc:
        code = 404 if exc.status_code == 404 else 502
        return jsonify({"status": "error", "message": str(exc)}), code
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500


@jira_bp.route("/issues/<issue_key>", methods=["GET"])
def get_issue(issue_key: str):
    """`GET /api/jira/issues/<key>` — resolve an issue (summary, status, browse URL)."""
    try:
        issue = jira_service.get_issue(issue_key)
        return jsonify({"status": "success", "issue": issue})
    except ValueError as exc:
        return jsonify({"status": "error", "message": str(exc)}), 400
    except XrayApiError as exc:
        code = 404 if getattr(exc, "status_code", None) == 404 else 502
        return jsonify({"status": "error", "message": str(exc)}), code
    except Exception as exc:
        return jsonify({"status": "error", "message": str(exc)}), 500
