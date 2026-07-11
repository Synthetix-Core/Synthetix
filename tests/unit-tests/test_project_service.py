"""Project service unit tests."""

from __future__ import annotations

import copy

import pytest

from backend.services.project_service import ProjectService, _scope_graph_changed

pytestmark = pytest.mark.unit


@pytest.fixture
def project_service(temp_data_dir):
    from backend.db.database import Database
    from backend.profile_context import build_profile_paths

    paths = build_profile_paths("default")
    return ProjectService(database=Database(paths), paths=paths)


def test_scope_graph_unchanged_on_identical_payload(project_service, sample_regression_scope):
    project_service.save_project("noop_scope", sample_regression_scope, revive_deleted=True)
    loaded = project_service.load_project("noop_scope")
    payload = copy.deepcopy(loaded)
    assert _scope_graph_changed(loaded, payload) is False


def test_verified_scope_allows_meta_only_save(project_service, sample_regression_scope):
    payload = copy.deepcopy(sample_regression_scope)
    payload["meta"]["verified"] = True
    payload["meta"]["name"] = "verified_unit"
    project_service.save_project("verified_unit", payload, revive_deleted=True)

    loaded = project_service.load_project("verified_unit")
    meta_only = copy.deepcopy(loaded)
    meta_only["meta"]["description"] = "Updated description only"
    assert _scope_graph_changed(loaded, meta_only) is False


def test_snap_layout_on_load(project_service, sample_regression_scope):
    payload = copy.deepcopy(sample_regression_scope)
    payload["overview"]["nodes"][0]["x"] = 13.7
    payload["overview"]["nodes"][0]["y"] = 21.2
    project_service.save_project("layout_scope", payload, revive_deleted=True)
    loaded = project_service.load_project("layout_scope")
    node = loaded["overview"]["nodes"][0]
    assert node["x"] == 16
    assert node["y"] == 24
