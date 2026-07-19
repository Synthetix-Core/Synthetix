"""Unit tests for Xray mapper (no network) — one Test per module."""

from backend.services.xray_mapper import (
    apply_publish_metadata,
    build_import_execution_payload,
    get_module_xray_key,
    iter_executable_steps,
    iter_modules_with_steps,
    map_run_status,
)


def test_map_run_status():
    assert map_run_status("pass") == "PASSED"
    assert map_run_status("fail") == "FAILED"
    assert map_run_status("blocked") == "BLOCKED"
    assert map_run_status("not_run") == "TODO"
    assert map_run_status(None) == "TODO"


def test_build_import_payload_one_test_per_module_with_inner_steps(sample_regression_scope):
    scope = sample_regression_scope
    # Add a second step in the same module
    scope["subProjects"]["module_a"]["nodes"].append({
        "id": "s2",
        "label": "Step_2",
        "type": "check",
        "runStatus": "fail",
        "notes": "Assert redirect",
        "sections": [],
    })
    scope["subProjects"]["module_a"]["edges"] = [
        {"id": "e1", "from": "s1", "to": "s2", "dependency": "required"},
    ]

    payload = build_import_execution_payload(scope, project_key="QA", test_plan_key="QA-10")
    assert payload["info"]["project"] == "QA"
    assert payload["info"]["testPlanKey"] == "QA-10"
    # One Xray test for the whole module — not one per step
    assert len(payload["tests"]) == 1
    assert payload["tests"][0]["status"] == "FAILED"  # aggregated from fail step
    assert "testInfo" in payload["tests"][0]
    test_info = payload["tests"][0]["testInfo"]
    # Cloud rejects unknown testInfo fields (e.g. description) with 400.
    assert "description" not in test_info
    assert "version" not in payload["info"]
    steps = test_info["steps"]
    assert len(steps) == 2
    assert "Step_1" in steps[0]["action"]
    assert "Step_2" in steps[1]["action"]
    assert "Depends on" in steps[1]["action"]
    assert "URL" in steps[0]["data"]


def test_reuses_module_xray_key(sample_regression_scope):
    scope = sample_regression_scope
    scope["overview"]["nodes"][0]["xrayTestKey"] = "QA-55"
    payload = build_import_execution_payload(scope, project_key="QA")
    assert payload["tests"][0]["testKey"] == "QA-55"
    assert "testInfo" not in payload["tests"][0]


def test_iter_skips_output(sample_regression_scope):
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
    modules = iter_modules_with_steps(scope)
    assert len(modules) == 1
    assert len(modules[0][2]) == 1


def test_apply_publish_metadata_stores_on_module(sample_regression_scope):
    scope = apply_publish_metadata(
        sample_regression_scope,
        execution_key="QA-200",
        provider="cloud",
        project_key="QA",
        test_keys_by_module_slug={"module_a": "QA-55"},
    )
    assert scope["meta"]["xray"]["lastExecutionKey"] == "QA-200"
    assert get_module_xray_key(scope, "module_a") == "QA-55"
    assert scope["overview"]["nodes"][0]["xrayTestKey"] == "QA-55"
    assert scope["subProjects"]["module_a"]["meta"]["xrayTestKey"] == "QA-55"


def test_build_payload_rejects_empty_scope():
    import pytest
    with pytest.raises(ValueError, match="No modules"):
        build_import_execution_payload(
            {"meta": {"name": "empty"}, "overview": {"nodes": [], "edges": []}, "subProjects": {}},
            project_key="QA",
        )
