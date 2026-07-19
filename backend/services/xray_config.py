"""Xray / Jira integration config (Cloud + Data Center).

Stored under ``{profile_data_dir}/integrations/xray.json``.
Secrets may be overridden by environment variables (preferred in CI).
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
    # Cloud
    "cloudBaseUrl": "https://xray.cloud.getxray.app/api/v2",
    "clientId": "",
    "clientSecret": "",
    # Data Center / Server
    "jiraBaseUrl": "",
    "authType": "token",  # token (Bearer PAT) | basic (user + apiToken/password)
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
    """Apply QA_GRAPH_XRAY_* env vars on top of stored config."""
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
            out[cfg_key] = value.strip() if cfg_key != "verifySsl" else value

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
    """Merge and persist config. Empty secret fields keep previous values."""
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
    current["verifySsl"] = bool(current.get("verifySsl", True))
    current["projectKey"] = str(current.get("projectKey") or "").strip().upper()
    current["testPlanKey"] = str(current.get("testPlanKey") or "").strip().upper()
    current["jiraBaseUrl"] = str(current.get("jiraBaseUrl") or "").rstrip("/")
    current["cloudBaseUrl"] = str(current.get("cloudBaseUrl") or DEFAULT_CONFIG["cloudBaseUrl"]).rstrip("/")

    path = _config_path()
    path.write_text(json.dumps(current, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return _env_overrides(current)


def public_xray_config(config: dict[str, Any] | None = None) -> dict[str, Any]:
    """Return config safe for the UI (secrets masked)."""
    cfg = deepcopy(config or load_xray_config())
    for key in SECRET_KEYS:
        if cfg.get(key):
            cfg[key] = "********"
        else:
            cfg[key] = ""
    cfg["hasClientSecret"] = bool((config or load_xray_config()).get("clientSecret"))
    cfg["hasApiToken"] = bool((config or load_xray_config()).get("apiToken") or (config or load_xray_config()).get("password"))
    return cfg


def validate_xray_config(config: dict[str, Any]) -> None:
    if not config.get("projectKey"):
        raise ValueError("Xray project key is required (e.g. QA).")
    provider = config.get("provider") or "cloud"
    if provider == "cloud":
        if not config.get("clientId") or not config.get("clientSecret"):
            raise ValueError("Xray Cloud requires clientId and clientSecret (API Key).")
    else:
        if not config.get("jiraBaseUrl"):
            raise ValueError("Jira Data Center requires jiraBaseUrl.")
        auth = config.get("authType") or "token"
        if auth == "token":
            if not config.get("apiToken"):
                raise ValueError("Jira Data Center token auth requires apiToken (PAT).")
        else:
            if not config.get("username") or not (config.get("apiToken") or config.get("password")):
                raise ValueError("Jira Data Center basic auth requires username and apiToken/password.")
