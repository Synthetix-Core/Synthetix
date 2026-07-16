"""Static assets and index smoke tests."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.api


def test_index_html(client):
    response = client.get("/")
    assert response.status_code == 200
    assert b"Synthetix Platform" in response.data or b"Synthetix" in response.data


def test_settings_page(client):
    response = client.get("/settings.html")
    assert response.status_code == 200


def test_vis_network_vendor(client):
    response = client.get("/vendor/vis-network/vis-network.min.js")
    assert response.status_code == 200
    assert len(response.data) > 1000


def test_lucide_vendor(client):
    response = client.get("/vendor/lucide/lucide.min.css")
    assert response.status_code == 200
