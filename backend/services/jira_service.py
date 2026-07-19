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

_TYPE_LABELS = {
    "subproject": "Module",
    "feature": "Feature",
    "step": "Test step",
    "action": "UI action",
    "input": "Test input",
    "coords": "UI target",
    "check": "Assertion",
    "output": "Module exit",
}

_RUN_STATUS_LABELS = {
    "pass": "Pass",
    "fail": "Fail",
    "blocked": "Blocked",
    "not_run": "Not run",
}


def _type_label(node_type: str) -> str:
    key = (node_type or "").strip().lower()
    return _TYPE_LABELS.get(key, (node_type or "").strip() or "Item")


def _run_status_label(status: str | None) -> str:
    key = (status or "").strip().lower()
    if not key:
        return ""
    return _RUN_STATUS_LABELS.get(key, key.replace("_", " ").title())


def _format_field_value(field: dict[str, Any]) -> str | None:
    label = (field.get("label") or field.get("id") or "").strip()
    ftype = (field.get("type") or "text").strip().lower()
    value = field.get("value")

    if value is None or value == "":
        return None

    if ftype == "password":
        display = "••••••"
    elif ftype == "yesno":
        truthy = value in (True, "yes", "true", "1", "Yes", "True")
        display = "Yes" if truthy else "No"
    elif ftype == "image":
        display = "(image attached)"
    elif ftype == "table":
        if isinstance(value, list):
            display = f"{len(value)} row(s)"
        else:
            display = "(table)"
    elif ftype == "coordinates":
        if isinstance(value, dict):
            x = value.get("x", "")
            y = value.get("y", "")
            display = f"x={x}, y={y}".strip(", ")
        else:
            display = str(value).strip()
    elif ftype == "json":
        text = str(value).strip()
        display = text if len(text) <= 200 else text[:197] + "…"
    elif isinstance(value, (list, dict)):
        return None
    else:
        display = str(value).strip()
        if len(display) > 400:
            display = display[:397] + "…"

    if not display:
        return None
    return f"{label}: {display}" if label else display


def _append_sections(lines: list[str], sections: Any, *, limit_sections: int = 12, limit_fields: int = 20) -> None:
    if not isinstance(sections, list) or not sections:
        return

    added_header = False
    for section in sections[:limit_sections]:
        if not isinstance(section, dict):
            continue
        title = (section.get("title") or "Section").strip() or "Section"
        fields = section.get("fields") or []
        rows: list[str] = []
        for field in fields[:limit_fields]:
            if not isinstance(field, dict):
                continue
            row = _format_field_value(field)
            if row:
                rows.append(row)
        if not rows:
            continue
        if not added_header:
            lines.append("")
            lines.append("## Test data")
            added_header = True
        lines.append("")
        lines.append(f"### {title}")
        for row in rows:
            lines.append(f"- {row}")


def build_issue_description(payload: dict[str, Any]) -> str:
    """Human-readable description for Jira (summary already has the title)."""
    notes = (payload.get("notes") or payload.get("description") or "").strip()
    tags = payload.get("tags") or []
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",") if t.strip()]
    tag_line = ", ".join(str(t).strip() for t in tags if str(t).strip())
    scope = (payload.get("scope") or "").strip()
    module = (payload.get("module") or payload.get("moduleSlug") or "").strip()
    kind = _type_label(payload.get("type") or "")
    run_status = _run_status_label(payload.get("runStatus"))
    step_count = payload.get("stepCount")
    targets = payload.get("targets")

    lines: list[str] = [
        "## Overview",
        "",
    ]
    if notes:
        lines.extend(notes.splitlines())
    else:
        lines.append(f"{kind} designed in Synthetix.")

    lines.append("")
    lines.append("## Details")
    lines.append(f"- Kind: {kind}")
    if scope:
        lines.append(f"- Scope: {scope}")
    if module:
        lines.append(f"- Module: {module}")
    if tag_line:
        lines.append(f"- Tags: {tag_line}")
    if run_status and (payload.get("type") or "").lower() not in {"subproject", "output"}:
        lines.append(f"- Run status: {run_status}")
    if step_count is not None and str(step_count).strip() != "":
        try:
            count = int(step_count)
            lines.append(f"- Steps in module: {count}")
        except (TypeError, ValueError):
            pass

    if isinstance(targets, list) and targets:
        lines.append("")
        lines.append("## Module links")
        for target in targets[:15]:
            if not isinstance(target, dict):
                continue
            slug = (target.get("slug") or "").strip()
            dep = (target.get("dependency") or "required").strip()
            label = (target.get("label") or "").strip()
            if not slug and not label:
                continue
            bit = label or slug
            extra = f" ({dep})" if dep else ""
            if slug and label and slug != label:
                lines.append(f"- {label} → {slug}{extra}")
            else:
                lines.append(f"- {bit}{extra}")

    _append_sections(lines, payload.get("sections"))

    bug_step = payload.get("bugStep") or payload.get("bug_step")
    if isinstance(bug_step, dict):
        lines.append("")
        lines.append("## Bug location")
        bug_label = (bug_step.get("label") or bug_step.get("id") or "Step").strip()
        lines.append(f"- Failing step: {bug_label}")
        bug_notes = (bug_step.get("notes") or "").strip()
        if bug_notes:
            lines.append(f"- Notes: {bug_notes}")
        bug_status = _run_status_label(bug_step.get("runStatus"))
        if bug_status:
            lines.append(f"- Run status: {bug_status}")
        _append_sections(lines, bug_step.get("sections"), limit_sections=8, limit_fields=15)

    module_steps = payload.get("moduleSteps") or payload.get("module_steps") or []
    if isinstance(module_steps, list) and module_steps:
        lines.append("")
        lines.append("## Module flow (all steps)")
        for index, step in enumerate(module_steps[:40], start=1):
            if not isinstance(step, dict):
                continue
            step_label = (step.get("label") or step.get("id") or f"Step {index}").strip()
            step_type = _type_label(step.get("type") or "step")
            step_status = _run_status_label(step.get("runStatus"))
            header = f"### {index}. {step_label}"
            meta = [step_type]
            if step_status:
                meta.append(step_status)
            lines.append("")
            lines.append(header)
            lines.append(f"- {' · '.join(meta)}")
            step_notes = (step.get("notes") or "").strip()
            if step_notes:
                lines.append(f"- Notes: {step_notes}")
            _append_sections(lines, step.get("sections"), limit_sections=6, limit_fields=12)

    related = payload.get("relatedIssueKeys") or payload.get("relatedKeys") or []
    if isinstance(related, str):
        related = [related]
    related_clean = []
    seen = set()
    for item in related:
        key = str(item or "").strip().upper()
        if key and key not in seen:
            seen.add(key)
            related_clean.append(key)
    if related_clean:
        lines.append("")
        lines.append("## Related in Synthetix")
        lines.append("Same scope / module family:")
        for key in related_clean[:20]:
            lines.append(f"- {key}")

    deps = payload.get("dependencies") or []
    if isinstance(deps, list) and deps:
        lines.append("")
        lines.append("## Dependencies")
        for dep in deps[:20]:
            if isinstance(dep, dict):
                frm = (dep.get("from") or dep.get("fromLabel") or "").strip()
                to = (dep.get("to") or dep.get("toLabel") or "").strip()
                kind_dep = (dep.get("dependency") or dep.get("type") or "").strip()
                if frm or to:
                    lines.append(f"- {frm} → {to}" + (f" ({kind_dep})" if kind_dep else ""))
            else:
                text = str(dep).strip()
                if text:
                    lines.append(f"- {text}")

    lines.append("")
    lines.append("—")
    lines.append("Synced from Synthetix Platform")
    return "\n".join(lines)


# Back-compat alias used by older imports/tests
_build_issue_description = build_issue_description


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
        description = build_issue_description(body)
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

        issue_key = issue.get("key") or ""
        related = body.get("relatedIssueKeys") or body.get("relatedKeys") or []
        if isinstance(related, str):
            related = [related]
        for other in related:
            other_key = str(other or "").strip().upper()
            if other_key and other_key != str(issue_key).upper():
                try:
                    client.link_issues(issue_key, other_key, link_type="Relates")
                except Exception as exc:
                    logger.info("Jira link skipped %s ↔ %s: %s", issue_key, other_key, exc)

        return {
            "action": action,
            "jiraIssueKey": issue.get("key"),
            "issue": issue,
        }
