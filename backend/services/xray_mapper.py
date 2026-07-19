"""Map Synthetix scopes to Xray import-execution JSON (Cloud + DC compatible)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

STATUS_MAP = {
    "pass": "PASSED",
    "fail": "FAILED",
    "blocked": "BLOCKED",
    "not_run": "TODO",
}


def map_run_status(status: str | None) -> str:
    key = (status or "not_run").strip().lower()
    return STATUS_MAP.get(key, "TODO")


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _step_action_text(node: dict[str, Any]) -> str:
    parts = [str(node.get("label") or node.get("id") or "Step").strip()]
    notes = (node.get("notes") or "").strip()
    if notes:
        parts.append(notes)
    sections = node.get("sections") or []
    for section in sections:
        title = (section.get("title") or "").strip()
        fields = section.get("fields") or []
        field_bits = []
        for field in fields:
            label = (field.get("label") or field.get("id") or "").strip()
            value = field.get("value")
            if value is None or value == "":
                continue
            if isinstance(value, (list, dict)):
                continue
            field_bits.append(f"{label}: {value}" if label else str(value))
        if title and field_bits:
            parts.append(f"{title} — " + "; ".join(field_bits[:8]))
        elif field_bits:
            parts.append("; ".join(field_bits[:8]))
    return "\n".join(parts)[:4000]


def iter_executable_steps(scope: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    """Return (module_slug, node) for non-subproject / non-output step nodes."""
    steps: list[tuple[str, dict[str, Any]]] = []
    sub_projects = scope.get("subProjects") or {}
    for slug, module in sub_projects.items():
        if not isinstance(module, dict):
            continue
        for node in module.get("nodes") or []:
            if not isinstance(node, dict):
                continue
            ntype = (node.get("type") or "").lower()
            if ntype in {"subproject", "output"}:
                continue
            steps.append((str(slug), node))
    return steps


def build_import_execution_payload(
    scope: dict[str, Any],
    *,
    project_key: str,
    test_plan_key: str = "",
    summary_prefix: str = "Synthetix",
) -> dict[str, Any]:
    """Build Xray JSON for POST .../import/execution (Cloud v2 + Raven 1.0)."""
    meta = scope.get("meta") or {}
    scope_name = meta.get("name") or "scope"
    release = (meta.get("release") or "").strip()
    description_bits = [
        f"Published from Synthetix scope «{scope_name}».",
    ]
    if meta.get("description"):
        description_bits.append(str(meta["description"]))
    if meta.get("ciPipelineUrl"):
        description_bits.append(f"CI: {meta['ciPipelineUrl']}")

    now = _now_iso()
    info: dict[str, Any] = {
        "project": project_key,
        "summary": f"{summary_prefix}: {scope_name}".strip(": "),
        "description": "\n".join(description_bits),
        "startDate": now,
        "finishDate": now,
    }
    if release:
        info["version"] = release
    if test_plan_key:
        info["testPlanKey"] = test_plan_key

    tests: list[dict[str, Any]] = []
    for module_slug, node in iter_executable_steps(scope):
        label = (node.get("label") or node.get("id") or "Step").strip()
        status = map_run_status(node.get("runStatus"))
        entry: dict[str, Any] = {
            "status": status,
            "comment": f"Module: {module_slug}",
            "start": now,
            "finish": now,
        }
        existing_key = (node.get("xrayTestKey") or "").strip()
        if existing_key:
            entry["testKey"] = existing_key
        else:
            entry["testInfo"] = {
                "summary": label[:255],
                "projectKey": project_key,
                "type": "Manual",
                "labels": ["synthetix", module_slug.replace(" ", "_")[:40]],
                "steps": [
                    {
                        "action": _step_action_text(node),
                        "data": "",
                        "result": "Step completes as expected",
                    }
                ],
            }
            tags = node.get("tags") or []
            if isinstance(tags, list):
                for tag in tags[:10]:
                    text = str(tag).strip()
                    if text and text not in entry["testInfo"]["labels"]:
                        entry["testInfo"]["labels"].append(text[:40])
        tests.append(entry)

    if not tests:
        raise ValueError("No executable test steps found in this scope to publish.")

    return {"info": info, "tests": tests}


def apply_publish_metadata(
    scope: dict[str, Any],
    *,
    execution_key: str,
    provider: str,
    project_key: str,
    test_keys_by_node_id: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Attach Xray sync metadata onto scope meta / nodes (mutates and returns scope)."""
    meta = dict(scope.get("meta") or {})
    xray_meta = dict(meta.get("xray") or {})
    xray_meta.update(
        {
            "provider": provider,
            "projectKey": project_key,
            "lastExecutionKey": execution_key,
            "lastPublishedAt": _now_iso(),
        }
    )
    meta["xray"] = xray_meta
    scope["meta"] = meta

    if test_keys_by_node_id:
        sub_projects = scope.get("subProjects") or {}
        for module in sub_projects.values():
            if not isinstance(module, dict):
                continue
            for node in module.get("nodes") or []:
                if not isinstance(node, dict):
                    continue
                node_id = str(node.get("id") or "")
                if node_id in test_keys_by_node_id:
                    node["xrayTestKey"] = test_keys_by_node_id[node_id]

    return scope
