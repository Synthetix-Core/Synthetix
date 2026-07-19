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
            return normalized

        blocks: list[dict[str, Any]] = []
        for raw_line in normalized.split("\n"):
            line = raw_line.rstrip()
            stripped = line.strip()
            if stripped == "—":
                blocks.append({"type": "rule"})
                continue
            if not stripped:
                blocks.append({"type": "paragraph", "content": []})
                continue
            if stripped.startswith("Synced from"):
                blocks.append({
                    "type": "paragraph",
                    "content": [{
                        "type": "text",
                        "text": stripped,
                        "marks": [{"type": "em"}],
                    }],
                })
                continue
            for prefix in ("Kind: ", "Scope: ", "Tags: "):
                if stripped.startswith(prefix):
                    label, _, value = stripped.partition(": ")
                    blocks.append({
                        "type": "paragraph",
                        "content": [
                            {"type": "text", "text": f"{label}: ", "marks": [{"type": "strong"}]},
                            {"type": "text", "text": value},
                        ],
                    })
                    break
            else:
                blocks.append({
                    "type": "paragraph",
                    "content": [{"type": "text", "text": stripped}],
                })

        return {"type": "doc", "version": 1, "content": blocks or [{"type": "paragraph", "content": [{"type": "text", "text": " "}]}]}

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
