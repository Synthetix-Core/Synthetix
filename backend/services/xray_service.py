"""Orchestrate Xray publish / module sync for Synthetix scopes."""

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
    build_manual_steps_for_module,
    get_module_xray_key,
    iter_executable_steps,
    iter_modules_with_steps,
    module_label,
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

    def preview(self, scope_name: str, *, module_slug: str | None = None) -> dict[str, Any]:
        config = self._effective()
        validate_xray_config(config)
        scope = get_project_service().load_project(scope_name)
        modules = iter_modules_with_steps(scope, only_slug=module_slug)
        steps = iter_executable_steps(scope) if not module_slug else [
            (slug, node) for slug, _m, ordered in modules for node in ordered
        ]
        return {
            "scope": scope_name,
            "module": module_slug or "",
            "provider": config.get("provider"),
            "projectKey": config.get("projectKey"),
            "testPlanKey": config.get("testPlanKey") or "",
            "moduleCount": len(modules),
            "stepCount": len(steps),
            "newTests": sum(1 for slug, *_ in modules if not get_module_xray_key(scope, slug)),
            "linkedTests": sum(1 for slug, *_ in modules if get_module_xray_key(scope, slug)),
            "statuses": _count_module_statuses(modules),
            "summary": f"{config.get('summaryPrefix') or 'Synthetix'}: {(scope.get('meta') or {}).get('name') or scope_name}",
        }

    def publish(self, scope_name: str, *, persist_keys: bool = True, module_slug: str | None = None) -> dict[str, Any]:
        config = self._effective()
        if not load_xray_config().get("enabled"):
            raise ValueError("Xray integration is disabled. Enable it in Settings.")
        validate_xray_config(config)

        project_service = get_project_service()
        scope = project_service.load_project(scope_name)
        modules = iter_modules_with_steps(scope, only_slug=module_slug)
        if not modules:
            raise ValueError(
                "No modules with executable steps found. "
                "Open a module, add steps, then upload to Xray."
            )

        client = build_xray_client(config)
        project_key = config["projectKey"]
        test_keys: dict[str, str] = {}
        created_any = False
        updated_any = False
        raw_results: list[dict[str, Any]] = []

        try:
            for slug, module, _ordered in modules:
                label = module_label(scope, slug, module)
                manual_steps = build_manual_steps_for_module(module)
                existing = get_module_xray_key(scope, slug)
                labels = ["synthetix", "module"]
                slug_label = "".join(ch if ch.isalnum() or ch in {"_", "-"} else "_" for ch in slug)[:40]
                if slug_label and slug_label not in labels:
                    labels.append(slug_label)

                result = client.sync_manual_test(
                    project_key=project_key,
                    summary=label[:255],
                    steps=manual_steps,
                    existing_key=existing,
                    labels=labels,
                )
                key = str(result.get("key") or existing or "").strip().upper()
                if not key:
                    raise XrayApiError(f"Xray sync for module «{slug}» returned no Test key.")
                test_keys[slug] = key
                if existing:
                    updated_any = True
                else:
                    created_any = True
                raw_results.append(result if isinstance(result, dict) else {"raw": result})
        except XrayApiError:
            raise
        except Exception as exc:
            raise XrayApiError(str(exc)) from exc

        execution_key = ""
        for item in raw_results:
            if isinstance(item, dict) and item.get("executionKey"):
                execution_key = str(item["executionKey"])
                break

        if persist_keys and test_keys:
            updated = apply_publish_metadata(
                scope,
                execution_key=execution_key
                or (scope.get("meta") or {}).get("xray", {}).get("lastExecutionKey")
                or "",
                provider=str(config.get("provider") or "cloud"),
                project_key=project_key,
                test_keys_by_module_slug=test_keys,
            )
            project_service.save_project(scope_name, updated)
            scope = updated

        action = "created" if created_any and not updated_any else (
            "updated" if updated_any and not created_any else "synced"
        )

        xray_key = ""
        if module_slug:
            xray_key = test_keys.get(module_slug) or get_module_xray_key(scope, module_slug)

        log_action(
            logger,
            "Xray publish",
            scope=scope_name,
            module=module_slug or "*",
            provider=config.get("provider"),
            execution=execution_key,
            tests=len(test_keys),
        )
        return {
            "status": "success",
            "action": action,
            "scope": scope_name,
            "module": module_slug or "",
            "provider": config.get("provider"),
            "projectKey": project_key,
            "executionKey": execution_key,
            "xrayTestKey": xray_key,
            "testCount": len(test_keys),
            "moduleCount": len(modules),
            "persistedTestKeys": len(test_keys) if persist_keys else 0,
            "testKeys": test_keys,
            "raw": raw_results[0] if len(raw_results) == 1 else raw_results,
        }

    def sync_module(self, scope_name: str, module_slug: str, *, persist_keys: bool = True) -> dict[str, Any]:
        """Create or update one module as a single Xray Manual Test (all steps inside)."""
        slug = (module_slug or "").strip()
        if not slug:
            raise ValueError("moduleSlug is required.")
        scope = get_project_service().load_project(scope_name)
        modules = iter_modules_with_steps(scope, only_slug=slug)
        if not modules:
            raise ValueError(
                f"Module «{slug}» has no executable steps to upload. "
                "Add steps inside the module first."
            )
        return self.publish(scope_name, persist_keys=persist_keys, module_slug=slug)


def _count_module_statuses(modules: list[tuple[str, dict[str, Any], list[dict[str, Any]]]]) -> dict[str, int]:
    from backend.services.xray_mapper import aggregate_module_status

    counts: dict[str, int] = {}
    for _slug, _module, steps in modules:
        status = aggregate_module_status(steps)
        counts[status] = counts.get(status, 0) + 1
    return counts
