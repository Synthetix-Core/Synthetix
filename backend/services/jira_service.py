"""Orchestrate Jira connection and issue lookup (separate from Xray)."""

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
