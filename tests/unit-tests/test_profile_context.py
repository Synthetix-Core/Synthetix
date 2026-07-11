"""Workspace profile unit tests."""

from __future__ import annotations

import os

import pytest

from backend.profile_context import (
    build_profile_paths,
    create_workspace_profile,
    delete_workspace_profile,
    normalize_profile_name,
)

pytestmark = pytest.mark.unit


def test_normalize_profile_name():
    assert normalize_profile_name("default") == "default"
    assert normalize_profile_name(" QA_Alice ") == "QA_Alice"
    assert normalize_profile_name("bad name!") == "default"


def test_create_and_delete_profile(temp_data_dir):
    if os.environ.get("QA_GRAPH_DATA_DIR"):
        pytest.skip("Fixed data dir mode")

    import uuid
    name = f"unit_{uuid.uuid4().hex[:8]}"
    paths = create_workspace_profile(name)
    assert os.path.isdir(paths.data_dir)

    deleted = delete_workspace_profile(name)
    assert deleted.profile == name
    assert not os.path.isdir(build_profile_paths(name).data_dir)


def test_default_profile_paths(temp_data_dir):
    paths = build_profile_paths("default")
    assert paths.profile == "default"
    assert paths.database_path.endswith("data_game.db")
    assert str(temp_data_dir) in paths.data_dir
