"""Orchestrate Jira connection, issue lookup, and create/update from nodes."""

from __future__ import annotations

import logging
from typing import Any

from backend.logging_config import log_action
from backend.services.jira_clients import JiraClient
from backend.services.jira_config import (
    load_jira_config,
    public_jira_config,
    save_jira_config,
    validate_jira_config,
)
from backend.services.xray_clients import XrayApiError

logger = logging.getLogger("data_game")


def _type_label(node_type: str) -> str:
    labels = {
        "subproject": "Module",
        "feature": "Feature",
        "step": "Test step",
        "action": "UI action",
        "input": "Test input",
        "coords": "UI target",
        "check": "Assertion",
        "output": "Module exit",
    }
    key = (node_type or "").strip().lower()
    return labels.get(key, (node_type or "").strip() or "Item")


def _build_issue_description(payload: dict[str, Any]) -> str:
    """Human-readable description for Jira (summary already has the title)."""
    notes = (payload.get("notes") or payload.get("description") or "").strip()
    tags = payload.get("tags") or []
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",") if t.strip()]
    tag_line = ", ".join(str(t).strip() for t in tags if str(t).strip())
    scope = (payload.get("scope") or "").strip()
    kind = _type_label(payload.get("type") or "")

    lines: list[str] = []
    if notes:
        lines.append(notes)
    else:
        lines.append(f"{kind} designed in Synthetix.")

    meta: list[str] = []
    if kind:
        meta.append(f"Kind: {kind}")
    if scope:
        meta.append(f"Scope: {scope}")
    if tag_line:
        meta.append(f"Tags: {tag_line}")

    if meta:
        lines.append("")
        lines.append("—")
        lines.extend(meta)

    lines.append("")
    lines.append("Synced from Synthetix Platform")
    return "\n".join(lines)


class JiraService:
    def get_config(self) -> dict[str, Any]:
        return public_jira_config()

    def update_config(self, payload: dict[str, Any]) -> dict[str, Any]:
        saved = save_jira_config(payload)
        log_action(logger, "Jira config saved", provider=saved.get("provider"), project=saved.get("projectKey"))
        return public_jira_config(saved)

    def test_connection(self) -> dict[str, Any]:
        config = load_jira_config()
        if not config.get("enabled"):
            raise ValueError("Jira integration is disabled. Enable it in Settings.")
        validate_jira_config(config)
        result = JiraClient(config).test_connection()
        log_action(logger, "Jira connection OK", provider=config.get("provider"))
        return result

    def get_issue(self, issue_key: str) -> dict[str, Any]:
        config = load_jira_config()
        if not config.get("enabled"):
            raise ValueError("Jira integration is disabled. Enable it in Settings.")
        validate_jira_config(config)
        return JiraClient(config).get_issue(issue_key)

    def sync_issue_from_node(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Create a Jira issue when unlinked; update when ``jiraIssueKey`` is set."""
        config = load_jira_config()
        if not config.get("enabled"):
            raise ValueError("Jira integration is disabled. Enable it in Settings.")
        validate_jira_config(config)

        body = payload or {}
        summary = (body.get("label") or body.get("summary") or "").strip() or "Untitled"
        description = _build_issue_description(body)
        existing_key = (body.get("jiraIssueKey") or body.get("issueKey") or "").strip().upper()
        client = JiraClient(config)

        if existing_key:
            issue = client.update_issue(existing_key, summary=summary, description=description)
            action = "updated"
            log_action(logger, "Jira issue updated", key=issue.get("key"))
        else:
            if not (config.get("projectKey") or "").strip():
                raise ValueError(
                    "Set a Jira project key in Settings → Integrations → Jira before creating issues."
                )
            issue = client.create_issue(
                summary=summary,
                description=description,
                project_key=config.get("projectKey"),
                issue_type=body.get("issueType") or config.get("defaultIssueType"),
            )
            action = "created"
            log_action(logger, "Jira issue created", key=issue.get("key"))

        return {
            "action": action,
            "jiraIssueKey": issue.get("key"),
            "issue": issue,
        }
