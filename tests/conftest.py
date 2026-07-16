"""Shared pytest fixtures for Synthetix Platform tests."""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


@pytest.fixture(scope="session")
def temp_data_dir():
    """Isolated data root for tests (DB, profiles, attachments)."""
    with tempfile.TemporaryDirectory(prefix="data_game_test_", ignore_cleanup_errors=True) as tmp:
        tmp_path = Path(tmp)
        (tmp_path / "attachments").mkdir(parents=True, exist_ok=True)
        (tmp_path / "projects").mkdir(parents=True, exist_ok=True)
        (tmp_path / "profiles").mkdir(parents=True, exist_ok=True)
        (tmp_path / "bundle-staging").mkdir(parents=True, exist_ok=True)

        os.environ.pop("QA_GRAPH_DB", None)
        os.environ.pop("QA_GRAPH_DATA_DIR", None)

        import backend.config as config
        import backend.profile_context as profile_context

        config.ROOT_DATA_DIR = str(tmp_path)
        config.DATA_DIR = str(tmp_path)
        config.DATABASE_PATH = str(tmp_path / "data_game.db")
        config.PROJECTS_DIR = str(tmp_path / "projects")
        config.ATTACHMENTS_DIR = str(tmp_path / "attachments")
        profile_context.ROOT_DATA_DIR = str(tmp_path)

        yield tmp_path


@pytest.fixture(scope="session")
def app(temp_data_dir):
    from backend.app_factory import create_app

    return create_app()


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def sample_regression_scope() -> dict:
    return {
        "meta": {
            "name": "verify_regression",
            "description": "Regression template test",
            "release": "release_v1",
            "ciPipelineUrl": "https://pipeline.local/job/test",
            "changelog": [{
                "id": "c1",
                "at": "2026-06-06T10:00:00Z",
                "release": "release_v1",
                "text": "Initial regression scope",
                "author": "verify",
            }],
        },
        "overview": {
            "nodes": [{
                "id": "m1",
                "label": "Module_A",
                "type": "subproject",
                "slug": "module_a",
                "x": 0,
                "y": 0,
            }],
            "edges": [],
        },
        "subProjects": {
            "module_a": {
                "meta": {"label": "Module_A"},
                "nodes": [{
                    "id": "s1",
                    "label": "Step_1",
                    "type": "action",
                    "runStatus": "pass",
                    "sections": [{
                        "id": "sec1",
                        "title": "Nav",
                        "fields": [{
                            "id": "f1",
                            "label": "URL",
                            "type": "url",
                            "value": "/login",
                        }],
                    }],
                }],
                "edges": [],
            },
        },
    }
