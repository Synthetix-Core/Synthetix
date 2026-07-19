"""API tests for Xray routes (mocked remote calls)."""

from __future__ import annotations

from unittest.mock import patch

import pytest


@pytest.fixture
def xray_ready_scope(client, sample_regression_scope):
    sample_regression_scope["subProjects"]["module_a"]["nodes"][0]["runStatus"] = "pass"
    response = client.post("/api/projects/xray_demo", json=sample_regression_scope)
    assert response.status_code == 200
    return "xray_demo"


def test_xray_config_get_default(client):
    response = client.get("/api/xray/config")
    assert response.status_code == 200
    data = response.get_json()
    assert data["provider"] in {"cloud", "datacenter"}
    assert data["enabled"] is False
    assert "clientSecret" in data


def test_xray_config_put_and_mask_secrets(client):
    response = client.put("/api/xray/config", json={
        "enabled": True,
        "provider": "cloud",
        "projectKey": "qa",
        "clientId": "cid",
        "clientSecret": "super-secret",
    })
    assert response.status_code == 200
    config = response.get_json()["config"]
    assert config["projectKey"] == "QA"
    assert config["clientSecret"] == "********"
    assert config["hasClientSecret"] is True

    # Blank secret keeps previous
    response2 = client.put("/api/xray/config", json={
        "enabled": True,
        "provider": "cloud",
        "projectKey": "QA",
        "clientId": "cid",
        "clientSecret": "",
    })
    assert response2.status_code == 200
    assert response2.get_json()["config"]["hasClientSecret"] is True


def test_xray_preview_requires_config(client, xray_ready_scope):
    client.put("/api/xray/config", json={
        "enabled": True,
        "provider": "cloud",
        "projectKey": "QA",
        "clientId": "cid",
        "clientSecret": "secret",
    })
    response = client.post("/api/xray/preview", json={"scope": xray_ready_scope})
    assert response.status_code == 200
    data = response.get_json()
    assert data["moduleCount"] == 1
    assert data["stepCount"] == 1
    assert data["statuses"]["PASSED"] == 1


def test_xray_publish_mocked_cloud(client, xray_ready_scope):
    client.put("/api/xray/config", json={
        "enabled": True,
        "provider": "cloud",
        "projectKey": "QA",
        "clientId": "cid",
        "clientSecret": "secret",
    })

    with patch("backend.services.xray_service.build_xray_client") as build:
        client_mock = build.return_value
        client_mock.sync_manual_test.return_value = {"key": "QA-55", "issueId": "10001"}
        response = client.post("/api/xray/publish", json={"scope": xray_ready_scope})

    assert response.status_code == 200
    data = response.get_json()
    assert data["testCount"] == 1
    assert data["testKeys"]["module_a"] == "QA-55"

    loaded = client.get(f"/api/projects/{xray_ready_scope}").get_json()
    assert loaded["overview"]["nodes"][0]["xrayTestKey"] == "QA-55"


def test_xray_module_sync_mocked(client, xray_ready_scope):
    client.put("/api/xray/config", json={
        "enabled": True,
        "provider": "cloud",
        "projectKey": "QA",
        "clientId": "cid",
        "clientSecret": "secret",
    })
    with patch("backend.services.xray_service.build_xray_client") as build:
        build.return_value.sync_manual_test.return_value = {"key": "QA-77", "issueId": "10002"}
        response = client.post("/api/xray/modules/sync", json={
            "scope": xray_ready_scope,
            "moduleSlug": "module_a",
        })
    assert response.status_code == 200
    body = response.get_json()
    assert body["xrayTestKey"] == "QA-77"
    assert body["module"] == "module_a"


def test_xray_publish_disabled(client, xray_ready_scope):
    client.put("/api/xray/config", json={
        "enabled": False,
        "provider": "cloud",
        "projectKey": "QA",
        "clientId": "cid",
        "clientSecret": "secret",
    })
    response = client.post("/api/xray/publish", json={"scope": xray_ready_scope})
    assert response.status_code == 400
    assert "disabled" in response.get_json()["message"].lower()


def test_xray_test_connection_mocked_dc(client):
    client.put("/api/xray/config", json={
        "enabled": True,
        "provider": "datacenter",
        "projectKey": "QA",
        "useJiraConnection": False,
        "jiraBaseUrl": "https://jira.example.local",
        "authType": "token",
        "apiToken": "pat-token",
    })
    with patch("backend.services.xray_service.build_xray_client") as build:
        build.return_value.test_connection.return_value = {
            "ok": True,
            "provider": "datacenter",
            "message": "Connected to Jira as alice.",
        }
        response = client.post("/api/xray/test-connection")
    assert response.status_code == 200
    assert "alice" in response.get_json()["message"]
