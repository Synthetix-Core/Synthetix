"""Map Synthetix scopes to Xray — one Manual Test per module (all steps inside)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

STATUS_MAP = {
    "pass": "PASSED",
    "fail": "FAILED",
    "blocked": "BLOCKED",
    "not_run": "TODO",
}

STATUS_RANK = {
    "FAILED": 4,
    "BLOCKED": 3,
    "TODO": 2,
    "PASSED": 1,
}


def map_run_status(status: str | None) -> str:
    key = (status or "not_run").strip().lower()
    return STATUS_MAP.get(key, "TODO")


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _xray_safe_text(value: Any, limit: int = 4000) -> str:
    """Plain text safe for Xray Cloud JSON string fields."""
    text = str(value or "")
    text = text.replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("…", "...").replace("«", "\"").replace("»", "\"")
    text = text.replace("🧪", "").replace("—", "-").replace("←", "<-")
    if len(text) > limit:
        text = text[: max(0, limit - 3)] + "..."
    return text


def _is_executable_step(node: dict[str, Any]) -> bool:
    ntype = (node.get("type") or "").lower()
    return ntype not in {"subproject", "output"}


def _format_field_value(field: dict[str, Any]) -> str | None:
    label = (field.get("label") or field.get("id") or "").strip()
    ftype = (field.get("type") or "text").strip().lower()
    value = field.get("value")
    if value is None or value == "":
        return None
    if ftype == "password":
        display = "••••••"
    elif ftype == "yesno":
        display = "Yes" if value in (True, "yes", "true", "1", "Yes", "True") else "No"
    elif ftype == "image":
        display = "(image)"
    elif ftype == "table":
        display = f"{len(value)} row(s)" if isinstance(value, list) else "(table)"
    elif isinstance(value, (list, dict)):
        return None
    else:
        display = str(value).strip()
        if len(display) > 300:
            display = display[:297] + "…"
    if not display:
        return None
    return f"{label}: {display}" if label else display


def _step_data_block(node: dict[str, Any]) -> str:
    bits: list[str] = []
    for section in node.get("sections") or []:
        if not isinstance(section, dict):
            continue
        title = (section.get("title") or "").strip()
        rows: list[str] = []
        for field in section.get("fields") or []:
            if not isinstance(field, dict):
                continue
            row = _format_field_value(field)
            if row:
                rows.append(row)
        if not rows:
            continue
        if title:
            bits.append(f"[{title}] " + "; ".join(rows[:12]))
        else:
            bits.append("; ".join(rows[:12]))
    return "\n".join(bits)[:2000]


def _incoming_deps(node_id: str, nodes_by_id: dict[str, dict], edges: list[dict]) -> str:
    parts: list[str] = []
    for edge in edges:
        if not isinstance(edge, dict):
            continue
        if str(edge.get("to") or "") != str(node_id):
            continue
        src = nodes_by_id.get(str(edge.get("from") or ""))
        src_label = (src.get("label") if src else None) or edge.get("from") or "?"
        dep = (edge.get("dependency") or "required").strip()
        parts.append(f"{src_label} ({dep})")
    return ", ".join(parts[:8])


def _topo_order_steps(nodes: list[dict[str, Any]], edges: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Order executable steps by dependency edges; stable fallback to list order."""
    steps = [n for n in nodes if isinstance(n, dict) and _is_executable_step(n)]
    if not steps:
        return []
    ids = [str(n.get("id") or "") for n in steps]
    id_set = set(ids)
    index = {nid: i for i, nid in enumerate(ids)}
    indeg = {nid: 0 for nid in ids}
    adj: dict[str, list[str]] = {nid: [] for nid in ids}
    for edge in edges or []:
        if not isinstance(edge, dict):
            continue
        frm = str(edge.get("from") or "")
        to = str(edge.get("to") or "")
        if frm in id_set and to in id_set:
            adj[frm].append(to)
            indeg[to] += 1
    queue = sorted([nid for nid, d in indeg.items() if d == 0], key=lambda n: index[n])
    ordered_ids: list[str] = []
    while queue:
        nid = queue.pop(0)
        ordered_ids.append(nid)
        for nxt in sorted(adj[nid], key=lambda n: index[n]):
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                queue.append(nxt)
                queue.sort(key=lambda n: index[n])
    if len(ordered_ids) != len(ids):
        return steps
    by_id = {str(n.get("id") or ""): n for n in steps}
    return [by_id[nid] for nid in ordered_ids if nid in by_id]


def aggregate_module_status(steps: list[dict[str, Any]]) -> str:
    best = "PASSED"
    best_rank = 0
    if not steps:
        return "TODO"
    for node in steps:
        status = map_run_status(node.get("runStatus"))
        rank = STATUS_RANK.get(status, 0)
        if rank > best_rank:
            best = status
            best_rank = rank
    return best


def module_label(scope: dict[str, Any], slug: str, module: dict[str, Any]) -> str:
    meta = module.get("meta") or {}
    if isinstance(meta, dict) and (meta.get("label") or "").strip():
        return str(meta["label"]).strip()
    for node in (scope.get("overview") or {}).get("nodes") or []:
        if isinstance(node, dict) and (node.get("slug") or "") == slug:
            return str(node.get("label") or slug).strip()
    return slug


def _module_label(scope: dict[str, Any], slug: str, module: dict[str, Any]) -> str:
    return module_label(scope, slug, module)


def get_module_xray_key(scope: dict[str, Any], slug: str) -> str:
    module = (scope.get("subProjects") or {}).get(slug) or {}
    meta = module.get("meta") if isinstance(module, dict) else {}
    if isinstance(meta, dict):
        key = (meta.get("xrayTestKey") or "").strip()
        if key:
            return key
    for node in (scope.get("overview") or {}).get("nodes") or []:
        if isinstance(node, dict) and (node.get("slug") or "") == slug:
            return (node.get("xrayTestKey") or "").strip()
    return ""


def build_manual_steps_for_module(module: dict[str, Any]) -> list[dict[str, str]]:
    nodes = [n for n in (module.get("nodes") or []) if isinstance(n, dict)]
    edges = [e for e in (module.get("edges") or []) if isinstance(e, dict)]
    ordered = _topo_order_steps(nodes, edges)
    nodes_by_id = {str(n.get("id") or ""): n for n in nodes}
    manual: list[dict[str, str]] = []
    for index, node in enumerate(ordered, start=1):
        label = str(node.get("label") or node.get("id") or f"Step {index}").strip()
        ntype = (node.get("type") or "step").strip()
        notes = (node.get("notes") or "").strip()
        deps = _incoming_deps(str(node.get("id") or ""), nodes_by_id, edges)
        action_lines = [f"{index}. [{ntype}] {label}"]
        if notes:
            action_lines.append(notes)
        if deps:
            action_lines.append(f"Depends on: {deps}")
        data = _step_data_block(node)
        status = map_run_status(node.get("runStatus"))
        result = f"Expected: step completes successfully (current: {status})"
        manual.append({
            "action": "\n".join(action_lines)[:4000],
            "data": data,
            "result": result[:1000],
        })
    return manual


def build_module_test_description(scope: dict[str, Any], slug: str, module: dict[str, Any]) -> str:
    """Rich plain/wiki-ish description embedded in testInfo / Jira Test."""
    scope_name = ((scope.get("meta") or {}).get("name") or "scope")
    label = _module_label(scope, slug, module)
    steps = _topo_order_steps(
        [n for n in (module.get("nodes") or []) if isinstance(n, dict)],
        [e for e in (module.get("edges") or []) if isinstance(e, dict)],
    )
    lines = [
        f"🧪 Synthetix module test — {label}",
        "",
        f"Scope: {scope_name}",
        f"Module: {slug}",
        f"Steps: {len(steps)}",
        "",
        "This Xray Test groups the full module flow (steps, data, dependencies).",
        "",
        "— Flow —",
    ]
    nodes_by_id = {str(n.get("id") or ""): n for n in (module.get("nodes") or []) if isinstance(n, dict)}
    edges = [e for e in (module.get("edges") or []) if isinstance(e, dict)]
    for i, node in enumerate(steps, start=1):
        name = str(node.get("label") or node.get("id") or f"Step {i}").strip()
        status = map_run_status(node.get("runStatus"))
        deps = _incoming_deps(str(node.get("id") or ""), nodes_by_id, edges)
        line = f"{i}. {name} [{status}]"
        if deps:
            line += f" ← {deps}"
        lines.append(line)
    lines.append("")
    lines.append("Synced from Synthetix Platform")
    return "\n".join(lines)


def iter_modules_with_steps(
    scope: dict[str, Any],
    *,
    only_slug: str | None = None,
) -> list[tuple[str, dict[str, Any], list[dict[str, Any]]]]:
    """Return (slug, module, ordered_steps) for modules that have executable steps."""
    out: list[tuple[str, dict[str, Any], list[dict[str, Any]]]] = []
    sub_projects = scope.get("subProjects") or {}
    for slug, module in sub_projects.items():
        if only_slug and str(slug) != str(only_slug):
            continue
        if not isinstance(module, dict):
            continue
        nodes = [n for n in (module.get("nodes") or []) if isinstance(n, dict)]
        edges = [e for e in (module.get("edges") or []) if isinstance(e, dict)]
        steps = _topo_order_steps(nodes, edges)
        if not steps:
            continue
        out.append((str(slug), module, steps))
    return out


def iter_executable_steps(scope: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    """Compatibility helper: flat (module_slug, step_node) list."""
    flat: list[tuple[str, dict[str, Any]]] = []
    for slug, _module, steps in iter_modules_with_steps(scope):
        for node in steps:
            flat.append((slug, node))
    return flat


def build_import_execution_payload(
    scope: dict[str, Any],
    *,
    project_key: str,
    test_plan_key: str = "",
    summary_prefix: str = "Synthetix",
    only_module: str | None = None,
) -> dict[str, Any]:
    """One Xray Manual Test per module — all Synthetix steps become Manual steps."""
    meta = scope.get("meta") or {}
    scope_name = meta.get("name") or "scope"
    description_bits = [
        f"Published from Synthetix scope \"{scope_name}\".",
        "Each Xray Test = one Synthetix module (complete flow).",
    ]
    if meta.get("description"):
        description_bits.append(str(meta["description"]))
    if meta.get("ciPipelineUrl"):
        description_bits.append(f"CI: {meta['ciPipelineUrl']}")

    now = _now_iso()
    # Keep info fields conservative: invalid Fix Version / Test Plan keys
    # often surface as a generic "not valid Xray Format" 400 from Cloud.
    info: dict[str, Any] = {
        "project": project_key,
        "summary": f"{summary_prefix}: {scope_name}".strip(": ")[:255],
        "description": _xray_safe_text("\n".join(description_bits), 4000),
        "startDate": now,
        "finishDate": now,
    }
    # Do not auto-map scope.meta.release → info.version (must exist in Jira).
    if test_plan_key and "-" in test_plan_key and test_plan_key.split("-", 1)[-1].isdigit():
        info["testPlanKey"] = test_plan_key

    tests: list[dict[str, Any]] = []
    for slug, module, steps in iter_modules_with_steps(scope, only_slug=only_module):
        label = _module_label(scope, slug, module)
        status = aggregate_module_status(steps)
        existing_key = get_module_xray_key(scope, slug)
        entry: dict[str, Any] = {
            "status": status,
            "start": now,
            "finish": now,
        }
        if existing_key:
            entry["testKey"] = existing_key
        else:
            manual_steps = build_manual_steps_for_module(module)
            # Xray Cloud testInfo schema: summary, type, projectKey, labels?, steps?
            # Do NOT send "description" — it triggers "Result is not valid Xray Format".
            labels = ["synthetix", "module"]
            slug_label = "".join(ch if ch.isalnum() or ch in {"_", "-"} else "_" for ch in slug)[:40]
            if slug_label and slug_label not in labels:
                labels.append(slug_label)
            entry["testInfo"] = {
                "summary": _xray_safe_text(label, 255),
                "projectKey": project_key,
                "type": "Manual",
                "labels": labels,
                "steps": [
                    {
                        "action": _xray_safe_text(step.get("action") or f"Step {i}", 4000),
                        "data": _xray_safe_text(step.get("data") or "", 2000),
                        "result": _xray_safe_text(
                            step.get("result") or "Step completes as expected",
                            1000,
                        ),
                    }
                    for i, step in enumerate(manual_steps, start=1)
                ],
            }
            if not entry["testInfo"]["steps"]:
                entry["testInfo"]["steps"] = [{
                    "action": _xray_safe_text(f"Execute module {label}", 4000),
                    "data": "",
                    "result": "Module flow completes successfully",
                }]
        entry["comment"] = _xray_safe_text(
            f"Module {label} ({slug}) - {len(steps)} step(s)",
            500,
        )
        entry["_moduleSlug"] = slug
        tests.append(entry)

    if not tests:
        raise ValueError(
            "No modules with executable steps found. "
            "Open a module, add steps, then upload to Xray."
        )

    return {
        "info": info,
        "tests": [{k: v for k, v in item.items() if not str(k).startswith("_")} for item in tests],
        "_moduleSlugs": [str(item.get("_moduleSlug") or "") for item in tests],
    }


def apply_publish_metadata(
    scope: dict[str, Any],
    *,
    execution_key: str,
    provider: str,
    project_key: str,
    test_keys_by_module_slug: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Attach Xray sync metadata onto scope meta / module nodes."""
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

    if not test_keys_by_module_slug:
        return scope

    sub_projects = scope.get("subProjects") or {}
    overview_nodes = (scope.get("overview") or {}).get("nodes") or []

    for slug, key in test_keys_by_module_slug.items():
        if not key:
            continue
        module = sub_projects.get(slug)
        if isinstance(module, dict):
            module_meta = dict(module.get("meta") or {})
            module_meta["xrayTestKey"] = key
            module["meta"] = module_meta
            # Clear legacy per-step keys to avoid confusion
            for node in module.get("nodes") or []:
                if isinstance(node, dict) and node.get("xrayTestKey"):
                    node.pop("xrayTestKey", None)
        for node in overview_nodes:
            if isinstance(node, dict) and (node.get("slug") or "") == slug:
                node["xrayTestKey"] = key

    return scope
