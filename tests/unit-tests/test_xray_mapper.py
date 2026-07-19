"""Unit tests for Xray mapper (no network)."""

from backend.services.xray_mapper import (
    apply_publish_metadata,
    build_import_execution_payload,
    iter_executable_steps,
    map_run_status,
)


def test_map_run_status():
    assert map_run_status("pass") == "PASSED"
    assert map_run_status("fail") == "FAILED"
    assert map_run_status("blocked") == "BLOCKED"
    assert map_run_status("not_run") == "TODO"
    assert map_run_status(None) == "TODO"


def test_build_import_payload_creates_tests_and_reuses_keys(sample_regression_scope):
    scope = sample_regression_scope
    scope["subProjects"]["module_a"]["nodes"][0]["runStatus"] = "pass"
    payload = build_import_execution_payload(scope, project_key="QA", test_plan_key="QA-10")
    assert payload["info"]["project"] == "QA"
    assert payload["info"]["testPlanKey"] == "QA-10"
    assert len(payload["tests"]) == 1
    assert payload["tests"][0]["status"] == "PASSED"
    assert "testInfo" in payload["tests"][0]

    scope["subProjects"]["module_a"]["nodes"][0]["xrayTestKey"] = "QA-55"
    payload2 = build_import_execution_payload(scope, project_key="QA")
    assert payload2["tests"][0]["testKey"] == "QA-55"
    assert "testInfo" not in payload2["tests"][0]


def test_iter_skips_subproject_and_output(sample_regression_scope):
    scope = sample_regression_scope
    scope["subProjects"]["module_a"]["nodes"].append({
        "id": "out1",
        "label": "Out",
        "type": "output",
        "runStatus": "pass",
    })
    steps = iter_executable_steps(scope)
    assert len(steps) == 1
    assert steps[0][1]["id"] == "s1"


def test_apply_publish_metadata(sample_regression_scope):
    scope = apply_publish_metadata(
        sample_regression_scope,
        execution_key="QA-200",
        provider="cloud",
        project_key="QA",
        test_keys_by_node_id={"s1": "QA-55"},
    )
    assert scope["meta"]["xray"]["lastExecutionKey"] == "QA-200"
    assert scope["subProjects"]["module_a"]["nodes"][0]["xrayTestKey"] == "QA-55"


def test_build_payload_rejects_empty_scope():
    import pytest
    with pytest.raises(ValueError, match="No executable"):
        build_import_execution_payload(
            {"meta": {"name": "empty"}, "overview": {"nodes": [], "edges": []}, "subProjects": {}},
            project_key="QA",
        )
