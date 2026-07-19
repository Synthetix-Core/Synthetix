"""Unit tests for Jira issue description formatting."""

from __future__ import annotations

from backend.services.jira_service import build_issue_description


def test_build_issue_description_includes_sections_and_meta():
    text = build_issue_description({
        "label": "Login",
        "type": "step",
        "notes": "User can sign in with email.",
        "scope": "REGRESSION_1",
        "module": "auth",
        "tags": ["smoke", "login"],
        "runStatus": "pass",
        "sections": [
            {
                "title": "Credentials",
                "fields": [
                    {"label": "Email", "type": "text", "value": "qa@example.com"},
                    {"label": "Password", "type": "password", "value": "secret"},
                    {"label": "Remember me", "type": "yesno", "value": True},
                ],
            },
        ],
    })

    assert "## Overview" in text
    assert "User can sign in with email." in text
    assert "## Details" in text
    assert "- Kind: Test step" in text
    assert "- Scope: REGRESSION_1" in text
    assert "- Module: auth" in text
    assert "- Tags: smoke, login" in text
    assert "- Run status: Pass" in text
    assert "## Test data" in text
    assert "### Credentials" in text
    assert "- Email: qa@example.com" in text
    assert "- Password: ••••••" in text
    assert "- Remember me: Yes" in text
    assert "Synced from Synthetix Platform" in text
    assert "Node:" not in text


def test_build_issue_description_module_includes_step_count():
    text = build_issue_description({
        "label": "Module_B",
        "type": "subproject",
        "description": "Checkout flow",
        "scope": "REGRESSION_1",
        "module": "module_b",
        "stepCount": 4,
    })
    assert "Checkout flow" in text
    assert "- Kind: Module" in text
    assert "- Steps in module: 4" in text
    assert "Run status" not in text


def test_build_issue_description_story_includes_module_steps():
    text = build_issue_description({
        "label": "Module_A",
        "type": "subproject",
        "module": "module_a",
        "moduleSteps": [
            {
                "label": "Open login",
                "type": "action",
                "runStatus": "pass",
                "notes": "Go to /login",
                "sections": [
                    {"title": "URL", "fields": [{"label": "Path", "type": "text", "value": "/login"}]},
                ],
            },
            {
                "label": "Submit",
                "type": "check",
                "runStatus": "fail",
                "sections": [],
            },
        ],
    })
    assert "## Module flow (all steps)" in text
    assert "### 1. Open login" in text
    assert "Go to /login" in text
    assert "- Path: /login" in text
    assert "### 2. Submit" in text


def test_build_issue_description_bug_includes_location():
    text = build_issue_description({
        "label": "Module_A",
        "type": "subproject",
        "bugStep": {
            "label": "Submit form",
            "notes": "Button does nothing",
            "runStatus": "fail",
            "sections": [
                {"title": "UI", "fields": [{"label": "Selector", "type": "text", "value": "#submit"}]},
            ],
        },
    })
    assert "## Bug location" in text
    assert "- Failing step: Submit form" in text
    assert "Button does nothing" in text
    assert "- Selector: #submit" in text
