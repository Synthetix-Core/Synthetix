"""Jira Cloud / Data Center REST client (issues + connection check)."""

from __future__ import annotations

from typing import Any

import requests

from backend.services.xray_clients import XrayApiError, _raise_for_response


class JiraClient:
    def __init__(self, config: dict[str, Any], session: requests.Session | None = None):
        self.config = config
        self.session = session or requests.Session()
        self.base_url = (config.get("baseUrl") or "").rstrip("/")
        self.verify_ssl = bool(config.get("verifySsl", True))
        self.provider = (config.get("provider") or "cloud").lower()

    def _headers(self) -> dict[str, str]:
        headers = {"Accept": "application/json", "Content-Type": "application/json"}
        auth_type = self.config.get("authType") or "basic"
        if auth_type == "token":
            headers["Authorization"] = f"Bearer {self.config.get('apiToken')}"
        return headers

    def _auth(self) -> tuple[str, str] | None:
        auth_type = self.config.get("authType") or "basic"
        if auth_type == "basic":
            user = self.config.get("username") or ""
            secret = self.config.get("apiToken") or self.config.get("password") or ""
            return (user, secret)
        return None

    def test_connection(self) -> dict[str, Any]:
        url = f"{self.base_url}/rest/api/2/myself"
        response = self.session.get(
            url,
            headers=self._headers(),
            auth=self._auth(),
            timeout=30,
            verify=self.verify_ssl,
        )
        _raise_for_response(response, "Jira connection")
        data = {}
        try:
            data = response.json()
        except Exception:
            pass
        display = data.get("displayName") or data.get("name") or data.get("emailAddress") or "ok"
        return {
            "ok": True,
            "provider": self.provider,
            "message": f"Connected to Jira as {display}.",
            "account": display,
        }

    def get_issue(self, issue_key: str) -> dict[str, Any]:
        key = (issue_key or "").strip().upper()
        if not key:
            raise ValueError("Issue key is required (e.g. PROJ-12).")
        url = f"{self.base_url}/rest/api/2/issue/{key}"
        response = self.session.get(
            url,
            headers=self._headers(),
            auth=self._auth(),
            params={"fields": "summary,status,issuetype,project"},
            timeout=30,
            verify=self.verify_ssl,
        )
        if response.status_code == 404:
            raise XrayApiError(f"Issue {key} not found.", status_code=404)
        _raise_for_response(response, f"Jira get issue {key}")
        data = response.json()
        fields = data.get("fields") or {}
        status = (fields.get("status") or {}).get("name") or ""
        itype = (fields.get("issuetype") or {}).get("name") or ""
        project = (fields.get("project") or {}).get("key") or ""
        return {
            "key": data.get("key") or key,
            "summary": fields.get("summary") or "",
            "status": status,
            "issueType": itype,
            "projectKey": project,
            "browseUrl": f"{self.base_url}/browse/{data.get('key') or key}",
        }

    def _issue_api_version(self) -> str:
        # Cloud create/update prefers API v3 (ADF description); DC stays on v2.
        return "3" if self.provider == "cloud" else "2"

    def _description_field(self, text: str) -> Any:
        normalized = (text or "").replace("\r\n", "\n").strip() or " "
        if self.provider != "cloud":
            return self._plain_description(normalized)
        return self._adf_description(normalized)

    def _plain_description(self, text: str) -> str:
        lines: list[str] = []
        for raw in text.split("\n"):
            stripped = raw.strip()
            if stripped.startswith("### "):
                lines.append("")
                lines.append(stripped[4:].strip())
                lines.append("-" * min(40, max(3, len(stripped[4:].strip()))))
            elif stripped.startswith("## "):
                lines.append("")
                lines.append(stripped[3:].strip().upper())
                lines.append("=" * min(40, max(3, len(stripped[3:].strip()))))
            elif stripped == "—":
                lines.append("-" * 24)
            elif stripped.startswith("- "):
                lines.append(f"• {stripped[2:].strip()}")
            else:
                lines.append(raw.rstrip())
        return "\n".join(lines).strip() or " "

    def _adf_description(self, text: str) -> dict[str, Any]:
        blocks: list[dict[str, Any]] = []
        bullet_items: list[dict[str, Any]] = []

        def flush_bullets() -> None:
            nonlocal bullet_items
            if not bullet_items:
                return
            blocks.append({"type": "bulletList", "content": bullet_items})
            bullet_items = []

        for raw_line in text.split("\n"):
            line = raw_line.rstrip()
            stripped = line.strip()

            if stripped.startswith("- "):
                bullet_items.append({
                    "type": "listItem",
                    "content": [{
                        "type": "paragraph",
                        "content": self._adf_inline(stripped[2:].strip()),
                    }],
                })
                continue

            flush_bullets()

            if stripped == "—":
                blocks.append({"type": "rule"})
                continue
            if not stripped:
                blocks.append({"type": "paragraph", "content": []})
                continue
            if stripped.startswith("### "):
                blocks.append({
                    "type": "heading",
                    "attrs": {"level": 3},
                    "content": [{
                        "type": "text",
                        "text": stripped[4:].strip() or " ",
                        "marks": [{"type": "textColor", "attrs": {"color": "#172B4D"}}],
                    }],
                })
                continue
            if stripped.startswith("## "):
                title = stripped[3:].strip() or " "
                color = "#0052CC"
                if "Overview" in title:
                    color = "#0052CC"
                elif "Details" in title or "Test data" in title:
                    color = "#403294"
                elif "link" in title.lower() or "Related" in title:
                    color = "#006644"
                blocks.append({
                    "type": "heading",
                    "attrs": {"level": 2},
                    "content": [{
                        "type": "text",
                        "text": title,
                        "marks": [{"type": "textColor", "attrs": {"color": color}}],
                    }],
                })
                continue
            if stripped.startswith(":::panel "):
                # :::panel info|success|warning|note  → opened by following lines until :::
                # Handled via simple markers converted earlier; skip raw here.
                continue
            if stripped.startswith("Synced from"):
                blocks.append({
                    "type": "panel",
                    "attrs": {"panelType": "info"},
                    "content": [{
                        "type": "paragraph",
                        "content": [{
                            "type": "text",
                            "text": stripped,
                            "marks": [{"type": "em"}],
                        }],
                    }],
                })
                continue

            blocks.append({
                "type": "paragraph",
                "content": self._adf_inline(stripped),
            })

        flush_bullets()
        return {
            "type": "doc",
            "version": 1,
            "content": blocks or [{"type": "paragraph", "content": [{"type": "text", "text": " "}]}],
        }

    def _adf_inline(self, text: str) -> list[dict[str, Any]]:
        """Bold known labels like ``Kind:`` / ``Email:`` at the start of a line or bullet."""
        for prefix in (
            "Kind: ", "Scope: ", "Module: ", "Tags: ", "Run status: ", "Steps in module: ",
        ):
            if text.startswith(prefix):
                return [
                    {"type": "text", "text": prefix, "marks": [{"type": "strong"}]},
                    {"type": "text", "text": text[len(prefix):]},
                ]
        if ": " in text and len(text) < 220:
            label, _, value = text.partition(": ")
            if label and value and len(label) <= 48 and "://" not in label:
                return [
                    {"type": "text", "text": f"{label}: ", "marks": [{"type": "strong"}]},
                    {"type": "text", "text": value},
                ]
        return [{"type": "text", "text": text or " "}]


    def create_issue(
        self,
        *,
        summary: str,
        description: str = "",
        project_key: str | None = None,
        issue_type: str | None = None,
    ) -> dict[str, Any]:
        project = (project_key or self.config.get("projectKey") or "").strip().upper()
        if not project:
            raise ValueError("Jira project key is required to create an issue (Settings → Integrations → Jira).")
        itype = (issue_type or self.config.get("defaultIssueType") or "Task").strip() or "Task"
        fields = {
            "project": {"key": project},
            "summary": (summary or "").strip() or "Untitled",
            "issuetype": {"name": itype},
            "description": self._description_field(description),
        }
        api = self._issue_api_version()
        url = f"{self.base_url}/rest/api/{api}/issue"
        response = self.session.post(
            url,
            headers=self._headers(),
            auth=self._auth(),
            json={"fields": fields},
            timeout=45,
            verify=self.verify_ssl,
        )
        _raise_for_response(response, "Jira create issue")
        data = {}
        try:
            data = response.json()
        except Exception:
            pass
        key = (data.get("key") or "").strip().upper()
        if not key:
            raise XrayApiError("Jira create issue returned no key.", status_code=response.status_code)
        return self.get_issue(key)

    def update_issue(
        self,
        issue_key: str,
        *,
        summary: str | None = None,
        description: str | None = None,
    ) -> dict[str, Any]:
        key = (issue_key or "").strip().upper()
        if not key:
            raise ValueError("Issue key is required (e.g. PROJ-12).")
        fields: dict[str, Any] = {}
        if summary is not None:
            fields["summary"] = (summary or "").strip() or "Untitled"
        if description is not None:
            fields["description"] = self._description_field(description)
        if not fields:
            return self.get_issue(key)
        api = self._issue_api_version()
        url = f"{self.base_url}/rest/api/{api}/issue/{key}"
        response = self.session.put(
            url,
            headers=self._headers(),
            auth=self._auth(),
            json={"fields": fields},
            timeout=45,
            verify=self.verify_ssl,
        )
        if response.status_code == 404:
            raise XrayApiError(f"Issue {key} not found.", status_code=404)
        _raise_for_response(response, f"Jira update issue {key}")
        return self.get_issue(key)

    def link_issues(self, from_key: str, to_key: str, *, link_type: str = "Relates") -> None:
        """Create a Jira issue link (best-effort; ignores duplicates)."""
        source = (from_key or "").strip().upper()
        target = (to_key or "").strip().upper()
        if not source or not target or source == target:
            return
        api = self._issue_api_version()
        url = f"{self.base_url}/rest/api/{api}/issueLink"
        body = {
            "type": {"name": link_type},
            "inwardIssue": {"key": source},
            "outwardIssue": {"key": target},
        }
        response = self.session.post(
            url,
            headers=self._headers(),
            auth=self._auth(),
            json=body,
            timeout=30,
            verify=self.verify_ssl,
        )
        # 400 often means link already exists — ignore
        if response.status_code in {200, 201, 204, 400}:
            return
        _raise_for_response(response, f"Jira link {source} → {target}")

