"""API tests for Jira routes (mocked remote calls)."""

from __future__ import annotations

from unittest.mock import patch


def test_jira_config_get_default(client):
    response = client.get("/api/jira/config")
    assert response.status_code == 200
    data = response.get_json()
    assert data["enabled"] is False
    assert data["provider"] in {"cloud", "datacenter"}


def test_jira_config_put_masks_secrets(client):
    response = client.put("/api/jira/config", json={
        "enabled": True,
        "provider": "cloud",
        "baseUrl": "https://example.atlassian.net",
        "projectKey": "qa",
        "authType": "basic",
        "username": "user@example.com",
        "apiToken": "secret-token",
    })
    assert response.status_code == 200
    config = response.get_json()["config"]
    assert config["projectKey"] == "QA"
    assert config["apiToken"] == "********"
    assert config["hasApiToken"] is True


def test_jira_test_connection_mocked(client):
    client.put("/api/jira/config", json={
        "enabled": True,
        "provider": "cloud",
        "baseUrl": "https://example.atlassian.net",
        "authType": "basic",
        "username": "user@example.com",
        "apiToken": "token",
    })
    with patch("backend.services.jira_service.JiraClient") as cls:
        cls.return_value.test_connection.return_value = {
            "ok": True,
            "provider": "cloud",
            "message": "Connected to Jira as alice.",
        }
        response = client.post("/api/jira/test-connection")
    assert response.status_code == 200
    assert "alice" in response.get_json()["message"]


def test_jira_lookup_issue_mocked(client):
    client.put("/api/jira/config", json={
        "enabled": True,
        "provider": "cloud",
        "baseUrl": "https://example.atlassian.net",
        "authType": "basic",
        "username": "user@example.com",
        "apiToken": "token",
    })
    with patch("backend.services.jira_service.JiraClient") as cls:
        cls.return_value.get_issue.return_value = {
            "key": "QA-12",
            "summary": "Login flow",
            "status": "Open",
            "issueType": "Story",
            "projectKey": "QA",
            "browseUrl": "https://example.atlassian.net/browse/QA-12",
        }
        response = client.get("/api/jira/issues/QA-12")
    assert response.status_code == 200
    assert response.get_json()["issue"]["key"] == "QA-12"


def test_jira_disabled_blocks_connection(client):
    client.put("/api/jira/config", json={
        "enabled": False,
        "provider": "cloud",
        "baseUrl": "https://example.atlassian.net",
        "authType": "basic",
        "username": "user@example.com",
        "apiToken": "token",
    })
    response = client.post("/api/jira/test-connection")
    assert response.status_code == 400
    assert "disabled" in response.get_json()["message"].lower()


def _enable_jira(client):
    client.put("/api/jira/config", json={
        "enabled": True,
        "provider": "cloud",
        "baseUrl": "https://example.atlassian.net",
        "projectKey": "QA",
        "authType": "basic",
        "username": "user@example.com",
        "apiToken": "token",
    })


def test_jira_sync_creates_when_unlinked(client):
    _enable_jira(client)
    with patch("backend.services.jira_service.JiraClient") as cls:
        cls.return_value.create_issue.return_value = {
            "key": "QA-100",
            "summary": "Login step",
            "status": "Open",
            "issueType": "Task",
            "projectKey": "QA",
            "browseUrl": "https://example.atlassian.net/browse/QA-100",
        }
        response = client.post("/api/jira/issues/sync", json={
            "label": "Login step",
            "notes": "Check redirect",
            "type": "step",
            "tags": ["smoke"],
            "scope": "demo",
            "nodeId": "n1",
        })
    assert response.status_code == 200
    body = response.get_json()
    assert body["action"] == "created"
    assert body["jiraIssueKey"] == "QA-100"
    cls.return_value.create_issue.assert_called_once()
    cls.return_value.update_issue.assert_not_called()


def test_jira_sync_updates_when_linked(client):
    _enable_jira(client)
    with patch("backend.services.jira_service.JiraClient") as cls:
        cls.return_value.update_issue.return_value = {
            "key": "QA-12",
            "summary": "Login step v2",
            "status": "Open",
            "issueType": "Task",
            "projectKey": "QA",
            "browseUrl": "https://example.atlassian.net/browse/QA-12",
        }
        response = client.post("/api/jira/issues/sync", json={
            "label": "Login step v2",
            "notes": "Updated notes",
            "jiraIssueKey": "QA-12",
        })
    assert response.status_code == 200
    body = response.get_json()
    assert body["action"] == "updated"
    assert body["jiraIssueKey"] == "QA-12"
    cls.return_value.update_issue.assert_called_once()
    cls.return_value.create_issue.assert_not_called()


def test_jira_sync_requires_project_key_to_create(client):
    client.put("/api/jira/config", json={
        "enabled": True,
        "provider": "cloud",
        "baseUrl": "https://example.atlassian.net",
        "projectKey": "",
        "authType": "basic",
        "username": "user@example.com",
        "apiToken": "token",
    })
    response = client.post("/api/jira/issues/sync", json={"label": "No project"})
    assert response.status_code == 400
    assert "project key" in response.get_json()["message"].lower()
