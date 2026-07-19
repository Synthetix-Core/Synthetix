"""Xray integration config (Cloud API keys / Data Center Raven).

Stored under ``{profile_data_dir}/integrations/xray.json``.
For Data Center, credentials can be reused from the separate Jira integration.
"""

from __future__ import annotations

import json
import os
from copy import deepcopy
from pathlib import Path
from typing import Any

from backend.runtime import get_profile_paths

CONFIG_FILENAME = "xray.json"
SECRET_KEYS = (
    "clientSecret",
    "apiToken",
    "password",
)

DEFAULT_CONFIG: dict[str, Any] = {
    "enabled": False,
    "provider": "cloud",  # cloud | datacenter
    "projectKey": "",
    "testPlanKey": "",
    "summaryPrefix": "Synthetix",
    # When true (DC), reuse baseUrl + auth from the Jira integration.
    "useJiraConnection": True,
    # Cloud
    "cloudBaseUrl": "https://xray.cloud.getxray.app/api/v2",
    "clientId": "",
    "clientSecret": "",
    # Data Center override (used when useJiraConnection is false)
    "jiraBaseUrl": "",
    "authType": "token",
    "username": "",
    "apiToken": "",
    "password": "",
    "verifySsl": True,
}


def _config_path() -> Path:
    paths = get_profile_paths()
    folder = Path(paths.data_dir) / "integrations"
    folder.mkdir(parents=True, exist_ok=True)
    return folder / CONFIG_FILENAME


def _env_overrides(config: dict[str, Any]) -> dict[str, Any]:
    out = deepcopy(config)

    provider = (os.environ.get("QA_GRAPH_XRAY_PROVIDER") or "").strip().lower()
    if provider in {"cloud", "datacenter", "dc", "server"}:
        out["provider"] = "datacenter" if provider in {"dc", "server"} else provider

    if os.environ.get("QA_GRAPH_XRAY_ENABLED", "").strip().lower() in {"1", "true", "yes"}:
        out["enabled"] = True

    mapping = {
        "QA_GRAPH_XRAY_PROJECT_KEY": "projectKey",
        "QA_GRAPH_XRAY_TEST_PLAN_KEY": "testPlanKey",
        "QA_GRAPH_XRAY_CLOUD_BASE_URL": "cloudBaseUrl",
        "QA_GRAPH_XRAY_CLIENT_ID": "clientId",
        "QA_GRAPH_XRAY_CLIENT_SECRET": "clientSecret",
        "QA_GRAPH_XRAY_JIRA_BASE_URL": "jiraBaseUrl",
        "QA_GRAPH_XRAY_USERNAME": "username",
        "QA_GRAPH_XRAY_API_TOKEN": "apiToken",
        "QA_GRAPH_XRAY_PASSWORD": "password",
        "QA_GRAPH_XRAY_AUTH_TYPE": "authType",
    }
    for env_key, cfg_key in mapping.items():
        value = os.environ.get(env_key)
        if value is not None and str(value).strip() != "":
            out[cfg_key] = value.strip()

    use_jira = os.environ.get("QA_GRAPH_XRAY_USE_JIRA")
    if use_jira is not None and use_jira.strip() != "":
        out["useJiraConnection"] = use_jira.strip().lower() not in {"0", "false", "no"}

    verify = os.environ.get("QA_GRAPH_XRAY_VERIFY_SSL")
    if verify is not None and verify.strip() != "":
        out["verifySsl"] = verify.strip().lower() not in {"0", "false", "no"}

    return out


def load_xray_config(*, apply_env: bool = True) -> dict[str, Any]:
    path = _config_path()
    config = deepcopy(DEFAULT_CONFIG)
    if path.is_file():
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                config.update({k: raw[k] for k in DEFAULT_CONFIG if k in raw})
        except (OSError, json.JSONDecodeError):
            pass
    if apply_env:
        config = _env_overrides(config)
    return config


def save_xray_config(payload: dict[str, Any]) -> dict[str, Any]:
    current = load_xray_config(apply_env=False)
    incoming = payload or {}

    for key in DEFAULT_CONFIG:
        if key not in incoming:
            continue
        value = incoming[key]
        if key in SECRET_KEYS and (value is None or value == "" or value == "********"):
            continue
        current[key] = value

    if current.get("provider") not in {"cloud", "datacenter"}:
        current["provider"] = "cloud"
    if current.get("authType") not in {"token", "basic"}:
        current["authType"] = "token"
    current["enabled"] = bool(current.get("enabled"))
    current["useJiraConnection"] = bool(current.get("useJiraConnection", True))
    current["verifySsl"] = bool(current.get("verifySsl", True))
    current["projectKey"] = str(current.get("projectKey") or "").strip().upper()
    current["testPlanKey"] = str(current.get("testPlanKey") or "").strip().upper()
    current["jiraBaseUrl"] = str(current.get("jiraBaseUrl") or "").rstrip("/")
    current["cloudBaseUrl"] = str(current.get("cloudBaseUrl") or DEFAULT_CONFIG["cloudBaseUrl"]).rstrip("/")

    path = _config_path()
    path.write_text(json.dumps(current, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return _env_overrides(current)


def public_xray_config(config: dict[str, Any] | None = None) -> dict[str, Any]:
    full = config or load_xray_config()
    cfg = deepcopy(full)
    for key in SECRET_KEYS:
        cfg[key] = "********" if full.get(key) else ""
    cfg["hasClientSecret"] = bool(full.get("clientSecret"))
    cfg["hasApiToken"] = bool(full.get("apiToken") or full.get("password"))
    return cfg


def resolve_effective_xray_config(config: dict[str, Any] | None = None) -> dict[str, Any]:
    """Merge Jira connection into Xray config when useJiraConnection is set (DC)."""
    from backend.services.jira_config import load_jira_config

    cfg = deepcopy(config or load_xray_config())
    if (cfg.get("provider") or "cloud") != "datacenter":
        return cfg
    if not cfg.get("useJiraConnection", True):
        return cfg

    jira = load_jira_config()
    if not jira.get("enabled"):
        raise ValueError(
            "Xray Data Center is set to use the Jira integration, "
            "but Jira is disabled. Enable Jira or turn off “Use Jira connection”."
        )
    if not jira.get("baseUrl"):
        raise ValueError("Jira base URL is missing. Configure the Jira integration first.")

    cfg["jiraBaseUrl"] = jira["baseUrl"]
    cfg["authType"] = jira.get("authType") or "token"
    cfg["username"] = jira.get("username") or ""
    cfg["apiToken"] = jira.get("apiToken") or ""
    cfg["password"] = jira.get("password") or ""
    cfg["verifySsl"] = bool(jira.get("verifySsl", True))
    if not cfg.get("projectKey") and jira.get("projectKey"):
        cfg["projectKey"] = jira["projectKey"]
    return cfg


def _looks_like_issue_key(value: str) -> bool:
    """True for keys like ``XSP-11`` / ``SCRUM-6`` (project key + number)."""
    text = (value or "").strip().upper()
    if "-" not in text:
        return False
    prefix, _, suffix = text.partition("-")
    return bool(prefix) and suffix.isdigit()


def validate_xray_config(config: dict[str, Any]) -> None:
    provider = config.get("provider") or "cloud"
    project_key = (config.get("projectKey") or "").strip().upper()
    if not project_key:
        raise ValueError("Xray project key is required (e.g. QA or XSP — not an issue like XSP-11).")
    if _looks_like_issue_key(project_key):
        raise ValueError(
            f"«{project_key}» looks like a Jira issue key. "
            "Use the project key only (the letters before the dash), e.g. "
            f"«{project_key.split('-', 1)[0]}». "
            "Put Test Plan / Test Execution keys in the optional Test Plan field."
        )

    if provider == "cloud":
        if not config.get("clientId") or not config.get("clientSecret"):
            raise ValueError("Xray Cloud requires clientId and clientSecret (API Key).")
        return

    # datacenter — config should already be effective (merged) when validating for API calls
    if not config.get("jiraBaseUrl"):
        raise ValueError("Xray Data Center requires a Jira base URL (via Jira integration or override).")
    auth = config.get("authType") or "token"
    if auth == "token":
        if not config.get("apiToken"):
            raise ValueError("Xray Data Center token auth requires apiToken (PAT).")
    else:
        if not config.get("username") or not (config.get("apiToken") or config.get("password")):
            raise ValueError("Xray Data Center basic auth requires username and apiToken/password.")
