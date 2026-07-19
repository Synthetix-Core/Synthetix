"""Jira Cloud / Data Center connection config.

Stored under ``{profile_data_dir}/integrations/jira.json``.
Used for issue linking / browse URLs — separate from the Xray integration.
"""

from __future__ import annotations

import json
import os
from copy import deepcopy
from pathlib import Path
from typing import Any

from backend.runtime import get_profile_paths

CONFIG_FILENAME = "jira.json"
SECRET_KEYS = ("apiToken", "password")

DEFAULT_CONFIG: dict[str, Any] = {
    "enabled": False,
    "provider": "cloud",  # cloud | datacenter
    "baseUrl": "",  # https://yoursite.atlassian.net or https://jira.company.local
    "projectKey": "",
    "defaultIssueType": "Task",  # used when creating issues from steps/modules
    "authType": "basic",  # cloud: basic (email + API token); dc: token (PAT) | basic
    "username": "",  # email on Cloud, username on DC basic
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
    provider = (os.environ.get("QA_GRAPH_JIRA_PROVIDER") or "").strip().lower()
    if provider in {"cloud", "datacenter", "dc", "server"}:
        out["provider"] = "datacenter" if provider in {"dc", "server"} else provider
    if os.environ.get("QA_GRAPH_JIRA_ENABLED", "").strip().lower() in {"1", "true", "yes"}:
        out["enabled"] = True

    mapping = {
        "QA_GRAPH_JIRA_BASE_URL": "baseUrl",
        "QA_GRAPH_JIRA_PROJECT_KEY": "projectKey",
        "QA_GRAPH_JIRA_AUTH_TYPE": "authType",
        "QA_GRAPH_JIRA_USERNAME": "username",
        "QA_GRAPH_JIRA_EMAIL": "username",
        "QA_GRAPH_JIRA_API_TOKEN": "apiToken",
        "QA_GRAPH_JIRA_PASSWORD": "password",
    }
    for env_key, cfg_key in mapping.items():
        value = os.environ.get(env_key)
        if value is not None and str(value).strip() != "":
            out[cfg_key] = value.strip()

    verify = os.environ.get("QA_GRAPH_JIRA_VERIFY_SSL")
    if verify is not None and verify.strip() != "":
        out["verifySsl"] = verify.strip().lower() not in {"0", "false", "no"}
    return out


def load_jira_config(*, apply_env: bool = True) -> dict[str, Any]:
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


def save_jira_config(payload: dict[str, Any]) -> dict[str, Any]:
    current = load_jira_config(apply_env=False)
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
        current["authType"] = "basic" if current["provider"] == "cloud" else "token"
    current["enabled"] = bool(current.get("enabled"))
    current["verifySsl"] = bool(current.get("verifySsl", True))
    current["projectKey"] = str(current.get("projectKey") or "").strip().upper()
    current["defaultIssueType"] = str(current.get("defaultIssueType") or "Task").strip() or "Task"
    current["baseUrl"] = str(current.get("baseUrl") or "").rstrip("/")

    path = _config_path()
    path.write_text(json.dumps(current, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return _env_overrides(current)


def public_jira_config(config: dict[str, Any] | None = None) -> dict[str, Any]:
    full = config or load_jira_config()
    cfg = deepcopy(full)
    for key in SECRET_KEYS:
        cfg[key] = "********" if full.get(key) else ""
    cfg["hasApiToken"] = bool(full.get("apiToken") or full.get("password"))
    return cfg


def validate_jira_config(config: dict[str, Any]) -> None:
    if not config.get("baseUrl"):
        raise ValueError("Jira base URL is required (e.g. https://yoursite.atlassian.net).")
    provider = config.get("provider") or "cloud"
    auth = config.get("authType") or ("basic" if provider == "cloud" else "token")
    if auth == "token":
        if not config.get("apiToken"):
            raise ValueError("Jira token auth requires an API token / PAT.")
    else:
        if not config.get("username") or not (config.get("apiToken") or config.get("password")):
            raise ValueError("Jira basic auth requires email/username and API token.")
