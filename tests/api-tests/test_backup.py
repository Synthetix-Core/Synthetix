"""Backup API route tests."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.api


def test_backup_list_create_and_download(client, sample_regression_scope):
    seed = client.post(
        "/api/projects/backup_api_seed?revive=1",
        json={
            **sample_regression_scope,
            "meta": {**sample_regression_scope["meta"], "name": "backup_api_seed"},
        },
    )
    assert seed.status_code == 200

    listed = client.get("/api/backup?page=1&pageSize=5")
    assert listed.status_code == 200
    assert listed.get_json()["status"] == "success"

    created = client.post("/api/backup")
    assert created.status_code == 200
    payload = created.get_json()
    assert payload["status"] == "success"
    filename = payload["filename"]
    assert filename.startswith("data_game_")

    downloaded = client.get(f"/api/backup/download/{filename}")
    assert downloaded.status_code == 200

    missing = client.get("/api/backup/download/not_a_backup.db")
    assert missing.status_code == 404
