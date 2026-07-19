"""Orchestrate Xray publish / connection for Synthetix scopes."""

from __future__ import annotations

import logging
from typing import Any

from backend.logging_config import log_action
from backend.runtime import get_project_service
from backend.services.xray_clients import XrayApiError, build_xray_client
from backend.services.xray_config import (
    load_xray_config,
    public_xray_config,
    resolve_effective_xray_config,
    save_xray_config,
    validate_xray_config,
)
from backend.services.xray_mapper import (
    apply_publish_metadata,
    build_import_execution_payload,
    iter_executable_steps,
)

logger = logging.getLogger("data_game")


class XrayService:
    def get_config(self) -> dict[str, Any]:
        return public_xray_config()

    def update_config(self, payload: dict[str, Any]) -> dict[str, Any]:
        saved = save_xray_config(payload)
        log_action(logger, "Xray config saved", provider=saved.get("provider"), project=saved.get("projectKey"))
        return public_xray_config(saved)

    def _effective(self) -> dict[str, Any]:
        return resolve_effective_xray_config(load_xray_config())

    def test_connection(self) -> dict[str, Any]:
        config = self._effective()
        validate_xray_config(config)
        client = build_xray_client(config)
        result = client.test_connection()
        log_action(logger, "Xray connection OK", provider=config.get("provider"))
        return result

    def preview(self, scope_name: str) -> dict[str, Any]:
        config = self._effective()
        validate_xray_config(config)
        scope = get_project_service().load_project(scope_name)
        steps = iter_executable_steps(scope)
        payload = build_import_execution_payload(
            scope,
            project_key=config["projectKey"],
            test_plan_key=config.get("testPlanKey") or "",
            summary_prefix=config.get("summaryPrefix") or "Synthetix",
        )
        return {
            "scope": scope_name,
            "provider": config.get("provider"),
            "projectKey": config.get("projectKey"),
            "testPlanKey": config.get("testPlanKey") or "",
            "stepCount": len(steps),
            "newTests": sum(1 for t in payload["tests"] if "testInfo" in t),
            "linkedTests": sum(1 for t in payload["tests"] if "testKey" in t),
            "statuses": _count_statuses(payload["tests"]),
            "summary": payload["info"].get("summary"),
        }

    def publish(self, scope_name: str, *, persist_keys: bool = True) -> dict[str, Any]:
        config = self._effective()
        if not load_xray_config().get("enabled"):
            raise ValueError("Xray integration is disabled. Enable it in Settings.")
        validate_xray_config(config)

        project_service = get_project_service()
        scope = project_service.load_project(scope_name)
        payload = build_import_execution_payload(
            scope,
            project_key=config["projectKey"],
            test_plan_key=config.get("testPlanKey") or "",
            summary_prefix=config.get("summaryPrefix") or "Synthetix",
        )

        client = build_xray_client(config)
        try:
            result = client.import_execution(payload)
        except XrayApiError:
            raise
        except Exception as exc:
            raise XrayApiError(str(exc)) from exc

        execution_key = _extract_execution_key(result)
        test_keys = _extract_test_keys_aligned(result, scope) if persist_keys else {}

        if persist_keys and execution_key:
            updated = apply_publish_metadata(
                scope,
                execution_key=execution_key,
                provider=str(config.get("provider") or "cloud"),
                project_key=config["projectKey"],
                test_keys_by_node_id=test_keys or None,
            )
            project_service.save_project(scope_name, updated)

        log_action(
            logger,
            "Xray publish",
            scope=scope_name,
            provider=config.get("provider"),
            execution=execution_key,
            tests=len(payload["tests"]),
        )
        return {
            "status": "success",
            "scope": scope_name,
            "provider": config.get("provider"),
            "projectKey": config.get("projectKey"),
            "executionKey": execution_key,
            "testCount": len(payload["tests"]),
            "persistedTestKeys": len(test_keys),
            "raw": result,
        }


def _count_statuses(tests: list[dict[str, Any]]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for item in tests:
        status = str(item.get("status") or "TODO")
        counts[status] = counts.get(status, 0) + 1
    return counts


def _extract_execution_key(result: dict[str, Any]) -> str:
    for key in ("key", "testExecIssueKey", "testExecutionKey"):
        value = result.get(key)
        if value:
            return str(value)
    nested = result.get("testExecIssue") or result.get("testExecution") or {}
    if isinstance(nested, dict):
        for key in ("key", "testExecIssueKey"):
            if nested.get(key):
                return str(nested[key])
    return ""


def _extract_test_keys_aligned(result: dict[str, Any], scope: dict[str, Any]) -> dict[str, str]:
    """Best-effort: map returned test keys onto step node ids by order when possible."""
    steps = iter_executable_steps(scope)
    keys: list[str] = []

    for candidate in (
        result.get("tests"),
        result.get("testIssues"),
        (result.get("testExecIssue") or {}).get("tests") if isinstance(result.get("testExecIssue"), dict) else None,
    ):
        if isinstance(candidate, list):
            for item in candidate:
                if isinstance(item, str) and item:
                    keys.append(item)
                elif isinstance(item, dict):
                    key = item.get("key") or item.get("testKey") or item.get("issueKey")
                    if key:
                        keys.append(str(key))
            break

    mapping: dict[str, str] = {}
    for (slug, node), key in zip(steps, keys):
        node_id = str(node.get("id") or "")
        if node_id and key:
            mapping[node_id] = key
        _ = slug
    return mapping
