"""HTTP clients for Xray Cloud and Xray on Jira Data Center / Server."""

from __future__ import annotations

import json
import re
from typing import Any

import requests


class XrayApiError(RuntimeError):
    def __init__(self, message: str, *, status_code: int | None = None, body: Any = None):
        super().__init__(message)
        self.status_code = status_code
        self.body = body


def _raise_for_response(response: requests.Response, action: str) -> None:
    if response.ok:
        return
    detail = ""
    try:
        payload = response.json()
        detail = payload.get("error") or payload.get("message") or payload.get("errorMessages") or str(payload)
        if isinstance(detail, list):
            detail = "; ".join(str(x) for x in detail)
    except Exception:
        detail = (response.text or "")[:500]
    raise XrayApiError(
        f"{action} failed ({response.status_code}): {detail or response.reason}",
        status_code=response.status_code,
        body=detail,
    )


def _normalize_steps(steps: list[dict[str, Any]] | None) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for index, step in enumerate(steps or [], start=1):
        if not isinstance(step, dict):
            continue
        out.append({
            "action": str(step.get("action") or f"Step {index}")[:4000],
            "data": str(step.get("data") or "")[:2000],
            "result": str(step.get("result") or "Step completes as expected")[:1000],
        })
    if not out:
        out.append({
            "action": "Execute test",
            "data": "",
            "result": "Test completes successfully",
        })
    return out


def _jira_key_from_field(value: Any) -> str:
    if isinstance(value, str):
        # Sometimes returned as JSON string: {"key":"XSP-1"}
        text = value.strip()
        if text.startswith("{"):
            try:
                parsed = json.loads(text)
                return str(parsed.get("key") or "").strip().upper()
            except Exception:
                return text.upper()
        return text.upper()
    if isinstance(value, dict):
        return str(value.get("key") or "").strip().upper()
    if isinstance(value, list) and value:
        return _jira_key_from_field(value[0])
    return ""


class XrayCloudClient:
    """Xray Cloud REST v2 + GraphQL (Manual Tests with real steps)."""

    def __init__(self, config: dict[str, Any], session: requests.Session | None = None):
        self.config = config
        self.session = session or requests.Session()
        self.base_url = (config.get("cloudBaseUrl") or "https://xray.cloud.getxray.app/api/v2").rstrip("/")
        self._token: str | None = None

    def authenticate(self) -> str:
        url = f"{self.base_url}/authenticate"
        response = self.session.post(
            url,
            json={
                "client_id": self.config.get("clientId"),
                "client_secret": self.config.get("clientSecret"),
            },
            timeout=30,
        )
        _raise_for_response(response, "Xray Cloud authenticate")
        token = response.text.strip().strip('"')
        if not token:
            raise XrayApiError("Xray Cloud authenticate returned an empty token.")
        self._token = token
        return token

    def _auth_headers(self) -> dict[str, str]:
        if not self._token:
            self.authenticate()
        return {
            "Authorization": f"Bearer {self._token}",
            "Content-Type": "application/json",
        }

    def test_connection(self) -> dict[str, Any]:
        token = self.authenticate()
        return {
            "ok": True,
            "provider": "cloud",
            "message": "Authenticated with Xray Cloud.",
            "tokenPreview": f"{token[:8]}…" if len(token) > 8 else "***",
        }

    def import_execution(self, payload: dict[str, Any]) -> dict[str, Any]:
        url = f"{self.base_url}/import/execution"
        response = self.session.post(url, headers=self._auth_headers(), json=payload, timeout=120)
        _raise_for_response(response, "Xray Cloud import execution")
        try:
            data = response.json()
        except Exception as exc:
            raise XrayApiError(f"Invalid JSON from Xray Cloud: {exc}") from exc
        return data if isinstance(data, dict) else {"raw": data}

    def graphql(self, query: str, variables: dict[str, Any] | None = None) -> dict[str, Any]:
        url = f"{self.base_url}/graphql"
        response = self.session.post(
            url,
            headers=self._auth_headers(),
            json={"query": query, "variables": variables or {}},
            timeout=90,
        )
        _raise_for_response(response, "Xray Cloud GraphQL")
        try:
            payload = response.json()
        except Exception as exc:
            raise XrayApiError(f"Invalid JSON from Xray GraphQL: {exc}") from exc
        errors = payload.get("errors") or []
        if errors:
            messages = []
            for err in errors:
                if isinstance(err, dict):
                    messages.append(str(err.get("message") or err))
                else:
                    messages.append(str(err))
            raise XrayApiError(
                "Xray GraphQL error: " + "; ".join(messages)[:800],
                body=errors,
            )
        data = payload.get("data")
        if not isinstance(data, dict):
            raise XrayApiError("Xray GraphQL returned no data.")
        return data

    def create_manual_test(
        self,
        *,
        project_key: str,
        summary: str,
        steps: list[dict[str, Any]],
        labels: list[str] | None = None,
    ) -> dict[str, str]:
        """Create a Manual Test with Action / Data / Expected Result steps (Xray Test Steps UI)."""
        normalized = _normalize_steps(steps)
        clean_labels = [str(x).strip() for x in (labels or ["synthetix"]) if str(x).strip()]
        # Build mutation with variables for steps; jira fields inline (Xray JSON scalar quirks).
        steps_literal = ", ".join(
            "{{ action: {a}, data: {d}, result: {r} }}".format(
                a=json.dumps(step["action"]),
                d=json.dumps(step["data"]),
                r=json.dumps(step["result"]),
            )
            for step in normalized
        )
        labels_literal = ", ".join(json.dumps(label) for label in clean_labels) or json.dumps("synthetix")
        query = f"""
        mutation {{
          createTest(
            testType: {{ name: "Manual" }}
            steps: [ {steps_literal} ]
            jira: {{
              fields: {{
                summary: {json.dumps((summary or "Untitled")[:255])}
                project: {{ key: {json.dumps(project_key)} }}
                labels: [ {labels_literal} ]
              }}
            }}
          ) {{
            test {{
              issueId
              jira(fields: ["key"])
              steps {{
                action
                data
                result
              }}
            }}
            warnings
          }}
        }}
        """
        data = self.graphql(query)
        created = (data.get("createTest") or {}).get("test") or {}
        issue_id = str(created.get("issueId") or "").strip()
        key = _jira_key_from_field(created.get("jira"))
        if not key and issue_id:
            # Fallback: resolve via getTests is expensive; keep issueId
            key = ""
        if not key and not issue_id:
            raise XrayApiError("Xray createTest returned no issue key/id.")
        return {"key": key, "issueId": issue_id}

    def get_test_by_jira_key(self, issue_key: str) -> dict[str, Any] | None:
        key = (issue_key or "").strip().upper()
        if not key or not re.match(r"^[A-Z][A-Z0-9_]+-\d+$", key):
            return None
        query = """
        query($jql: String!) {
          getTests(jql: $jql, limit: 1) {
            results {
              issueId
              jira(fields: ["key"])
              steps {
                id
                action
                data
                result
              }
            }
          }
        }
        """
        try:
            data = self.graphql(query, {"jql": f"key = {key}"})
        except XrayApiError:
            # Older schema may expose steps as a connection
            query_conn = """
            query($jql: String!) {
              getTests(jql: $jql, limit: 1) {
                results {
                  issueId
                  jira(fields: ["key"])
                  steps(limit: 100) {
                    results {
                      id
                      action
                      data
                      result
                    }
                  }
                }
              }
            }
            """
            data = self.graphql(query_conn, {"jql": f"key = {key}"})
        results = ((data.get("getTests") or {}).get("results") or [])
        if not results:
            return None
        test = results[0] if isinstance(results[0], dict) else {}
        steps_raw = test.get("steps")
        steps: list[dict[str, Any]] = []
        if isinstance(steps_raw, list):
            steps = [s for s in steps_raw if isinstance(s, dict)]
        elif isinstance(steps_raw, dict):
            nested = steps_raw.get("results") or []
            if isinstance(nested, list):
                steps = [s for s in nested if isinstance(s, dict)]
        return {
            "issueId": str(test.get("issueId") or "").strip(),
            "key": _jira_key_from_field(test.get("jira")) or key,
            "steps": steps,
        }

    def replace_manual_test_steps(
        self,
        *,
        issue_key: str,
        steps: list[dict[str, Any]],
    ) -> dict[str, str]:
        """Replace all Manual steps on an existing Test (remove + add)."""
        existing = self.get_test_by_jira_key(issue_key)
        if not existing or not existing.get("issueId"):
            raise XrayApiError(f"Xray Test {issue_key} not found for step update.")
        issue_id = existing["issueId"]
        for step in existing.get("steps") or []:
            step_id = str(step.get("id") or "").strip()
            if not step_id:
                continue
            self.graphql(
                f'mutation {{ removeTestStep(stepId: {json.dumps(step_id)}) }}'
            )
        for step in _normalize_steps(steps):
            query = f"""
            mutation {{
              addTestStep(
                issueId: {json.dumps(issue_id)}
                step: {{
                  action: {json.dumps(step["action"])}
                  data: {json.dumps(step["data"])}
                  result: {json.dumps(step["result"])}
                }}
              ) {{
                id
              }}
            }}
            """
            self.graphql(query)
        return {"key": existing.get("key") or issue_key.upper(), "issueId": issue_id}

    def sync_manual_test(
        self,
        *,
        project_key: str,
        summary: str,
        steps: list[dict[str, Any]],
        existing_key: str = "",
        labels: list[str] | None = None,
    ) -> dict[str, str]:
        """Create or update one Manual Test with full step definitions."""
        key = (existing_key or "").strip().upper()
        if key:
            return self.replace_manual_test_steps(issue_key=key, steps=steps)
        created = self.create_manual_test(
            project_key=project_key,
            summary=summary,
            steps=steps,
            labels=labels,
        )
        if not created.get("key") and created.get("issueId"):
            # Resolve key via getTests using issueId is awkward; try getTest
            resolved = self._key_from_issue_id(created["issueId"])
            if resolved:
                created["key"] = resolved
        if not created.get("key"):
            raise XrayApiError("Xray created a Test but did not return its Jira key.")
        return created

    def _key_from_issue_id(self, issue_id: str) -> str:
        query = f"""
        query {{
          getTest(issueId: {json.dumps(issue_id)}) {{
            jira(fields: ["key"])
          }}
        }}
        """
        try:
            data = self.graphql(query)
        except XrayApiError:
            return ""
        return _jira_key_from_field(((data.get("getTest") or {}).get("jira")))


class XrayDataCenterClient:
    """Xray Server / Data Center — Raven REST import execution."""

    def __init__(self, config: dict[str, Any], session: requests.Session | None = None):
        self.config = config
        self.session = session or requests.Session()
        self.base_url = (config.get("jiraBaseUrl") or "").rstrip("/")
        self.verify_ssl = bool(config.get("verifySsl", True))

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        auth_type = self.config.get("authType") or "token"
        if auth_type == "token":
            headers["Authorization"] = f"Bearer {self.config.get('apiToken')}"
        return headers

    def _auth(self) -> tuple[str, str] | None:
        if (self.config.get("authType") or "token") == "basic":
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
        _raise_for_response(response, "Jira Data Center connection")
        data = {}
        try:
            data = response.json()
        except Exception:
            pass
        display = data.get("displayName") or data.get("name") or data.get("emailAddress") or "ok"
        return {
            "ok": True,
            "provider": "datacenter",
            "message": f"Connected to Jira as {display}.",
            "account": display,
        }

    def import_execution(self, payload: dict[str, Any]) -> dict[str, Any]:
        paths = (
            "/rest/raven/1.0/import/execution",
            "/rest/raven/2.0/api/import/execution",
        )
        last_error: XrayApiError | None = None
        for path in paths:
            url = f"{self.base_url}{path}"
            response = self.session.post(
                url,
                headers=self._headers(),
                auth=self._auth(),
                json=payload,
                timeout=120,
                verify=self.verify_ssl,
            )
            if response.status_code == 404:
                last_error = XrayApiError(f"Endpoint not found: {path}", status_code=404)
                continue
            _raise_for_response(response, "Xray Data Center import execution")
            try:
                data = response.json()
            except Exception as exc:
                raise XrayApiError(f"Invalid JSON from Xray DC: {exc}") from exc
            return data if isinstance(data, dict) else {"raw": data}
        raise last_error or XrayApiError("No Xray import execution endpoint found on this Jira.")

    def sync_manual_test(
        self,
        *,
        project_key: str,
        summary: str,
        steps: list[dict[str, Any]],
        existing_key: str = "",
        labels: list[str] | None = None,
    ) -> dict[str, str]:
        """DC: create/update via import execution (testInfo.steps)."""
        now = __import__("datetime").datetime.now(
            __import__("datetime").timezone.utc
        ).replace(microsecond=0).isoformat().replace("+00:00", "Z")
        entry: dict[str, Any] = {
            "status": "TODO",
            "start": now,
            "finish": now,
            "comment": f"Synthetix sync — {summary}",
        }
        if existing_key:
            entry["testKey"] = existing_key.strip().upper()
        else:
            entry["testInfo"] = {
                "summary": (summary or "Untitled")[:255],
                "projectKey": project_key,
                "type": "Manual",
                "labels": labels or ["synthetix"],
                "steps": _normalize_steps(steps),
            }
        result = self.import_execution({
            "info": {
                "project": project_key,
                "summary": f"Synthetix: {summary}"[:255],
                "startDate": now,
                "finishDate": now,
            },
            "tests": [entry],
        })
        key = existing_key.strip().upper()
        if not key:
            # Extract from response
            for candidate in (result.get("testIssues"), result.get("tests")):
                if isinstance(candidate, list) and candidate:
                    item = candidate[0]
                    if isinstance(item, str):
                        key = item.upper()
                    elif isinstance(item, dict):
                        key = str(item.get("key") or item.get("testKey") or "").upper()
                    break
            if not key:
                nested = result.get("testExecIssue") or {}
                if isinstance(nested, dict):
                    tests = nested.get("tests") or []
                    if tests and isinstance(tests[0], dict):
                        key = str(tests[0].get("key") or "").upper()
                    elif tests and isinstance(tests[0], str):
                        key = tests[0].upper()
        if not key:
            raise XrayApiError("Xray DC import did not return a Test key.")
        return {"key": key, "issueId": "", "executionKey": str(result.get("key") or ""), "raw": result}


def build_xray_client(config: dict[str, Any]) -> XrayCloudClient | XrayDataCenterClient:
    provider = (config.get("provider") or "cloud").lower()
    if provider == "cloud":
        return XrayCloudClient(config)
    return XrayDataCenterClient(config)
