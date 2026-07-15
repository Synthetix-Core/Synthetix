"""Backup HTTP route coverage for unit-test CI job."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.unit


def test_backup_routes_list_create_download(client, temp_data_dir, sample_regression_scope):
    # Ensure the workspace SQLite file exists before creating a backup.
    seed = client.post("/api/projects/backup_seed?revive=1", json={
        **sample_regression_scope,
        "meta": {**sample_regression_scope["meta"], "name": "backup_seed"},
    })
    assert seed.status_code == 200

    listed = client.get("/api/backup?page=1&pageSize=5")
    assert listed.status_code == 200
    body = listed.get_json()
    assert body["status"] == "success"
    assert "pagination" in body

    created = client.post("/api/backup")
    assert created.status_code == 200
    payload = created.get_json()
    assert payload["status"] == "success"
    filename = payload["filename"]

    filtered = client.get("/api/backup?date=1999-01-01")
    assert filtered.status_code == 200

    downloaded = client.get(f"/api/backup/download/{filename}")
    assert downloaded.status_code == 200

    missing = client.get("/api/backup/download/not_a_backup.db")
    assert missing.status_code == 404


def test_backup_create_fails_when_database_missing(client, monkeypatch):
    import backend.routes.backup as backup_routes

    monkeypatch.setattr(backup_routes, "create_backup", lambda paths, force=True: None)
    response = client.post("/api/backup")
    assert response.status_code == 400
    assert response.get_json()["status"] == "error"
