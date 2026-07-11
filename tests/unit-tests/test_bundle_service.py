"""Bundle service canonicalization unit tests."""

from __future__ import annotations

import pytest

from backend.services.bundle_service import _canonical_node, _normalize_coord, sanitize_scope_payload

pytestmark = pytest.mark.unit


@pytest.mark.parametrize("value,expected", [
    (0, 0),
    (7.4, 8),
    (12, 16),
    (13.7, 16),
    ("bad", 0),
    (None, 0),
])
def test_normalize_coord(value, expected):
    assert _normalize_coord(value) == expected


def test_canonical_node_snaps_coordinates():
    node = _canonical_node({"label": " Step ", "type": "action", "x": 13, "y": 21})
    assert node["label"] == "Step"
    assert node["x"] == 16
    assert node["y"] == 24


def test_sanitize_scope_payload_strips_synthesized_overview_edges():
    payload = sanitize_scope_payload({
        "overview": {
            "nodes": [],
            "edges": [
                {"id": "manual", "from": "a", "to": "b", "dependency": "required"},
                {"id": "xmod:out:login", "from": "a", "to": "b", "dependency": "required"},
            ],
        },
        "subProjects": {},
    })
    edge_ids = [edge["id"] for edge in payload["overview"]["edges"]]
    assert edge_ids == ["manual"]
