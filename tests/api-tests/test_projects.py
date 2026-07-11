"""Projects API tests."""

from __future__ import annotations

import copy

import pytest

pytestmark = pytest.mark.api


def test_create_list_and_load_scope(client, sample_regression_scope):
    response = client.post(
        "/api/projects/verify_regression?revive=1",
        json=sample_regression_scope,
    )
    assert response.status_code == 200
    assert response.get_json()["status"] == "success"

    listed = client.get("/api/projects").get_json()
    names = [project["name"] for project in listed]
    assert "verify_regression" in names

    loaded = client.get("/api/projects/verify_regression").get_json()
    assert loaded["meta"]["release"] == "release_v1"
    assert loaded["meta"]["changelog"]


def test_verified_scope_lock(client, sample_regression_scope):
    payload = copy.deepcopy(sample_regression_scope)
    payload["meta"]["verified"] = True
    payload["meta"]["name"] = "verified_scope"

    assert client.post("/api/projects/verified_scope?revive=1", json=payload).status_code == 200

    blocked = copy.deepcopy(payload)
    blocked["overview"]["nodes"][0]["label"] = "Changed_Module"
    response = client.post("/api/projects/verified_scope", json=blocked)
    assert response.status_code == 400
    assert "complete and locked" in response.get_json()["message"]

    allowed = copy.deepcopy(blocked)
    response = client.post("/api/projects/verified_scope?editVerified=1", json=allowed)
    assert response.status_code == 200


def test_invalid_scope_name_rejected(client, sample_regression_scope):
    response = client.post(
        "/api/projects/bad name?revive=1",
        json=sample_regression_scope,
    )
    assert response.status_code == 400
