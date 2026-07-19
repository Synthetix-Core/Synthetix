"""HTTP clients for Xray Cloud and Xray on Jira Data Center / Server."""

from __future__ import annotations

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


class XrayCloudClient:
    """Xray Cloud REST v2 — authenticate + import execution."""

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
        # Prefer Raven 1.0; fall back to 2.0 path used by some Xray DC versions.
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


def build_xray_client(config: dict[str, Any]) -> XrayCloudClient | XrayDataCenterClient:
    provider = (config.get("provider") or "cloud").lower()
    if provider == "cloud":
        return XrayCloudClient(config)
    return XrayDataCenterClient(config)
