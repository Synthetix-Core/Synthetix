"""Export API tests."""

from __future__ import annotations

import json

import pytest

pytestmark = pytest.mark.api


@pytest.fixture
def saved_scope(client, sample_regression_scope):
    client.post("/api/projects/verify_regression?revive=1", json=sample_regression_scope)
    return "verify_regression"


def test_excel_export(client, saved_scope):
    response = client.post(
        "/api/export/excel",
        json={"scopes": [saved_scope], "options": {"includeSteps": True}},
    )
    assert response.status_code == 200
    assert len(response.data) > 1000


@pytest.mark.parametrize("fmt,min_size", [
    ("json", 200),
    ("playwright", 100),
    ("cypress", 100),
])
def test_automation_export(client, saved_scope, fmt, min_size):
    response = client.post(
        "/api/export/automation",
        json={"scopes": [saved_scope], "format": fmt},
    )
    assert response.status_code == 200
    assert len(response.data) >= min_size

    if fmt == "json":
        payload = json.loads(response.data.decode("utf-8"))
        assert payload.get("format") == "data-game-automation/1.0"
        assert payload["scopes"][0]["modules"][0]["steps"][0]["label"] == "Step_1"
