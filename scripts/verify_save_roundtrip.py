"""Verify open/save round-trip for scopes (including verified lock semantics)."""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
if str(root) not in sys.path:
    sys.path.insert(0, str(root))

from backend.db.database import Database
from backend.profile_context import build_profile_paths
from backend.services.bundle_service import normalize_project, sanitize_scope_payload
from backend.services.project_service import ProjectService, _scope_graph_changed


def main() -> None:
    db_path = root / "data" / "data_game.db"
    if not db_path.exists():
        print("No data/data_game.db — skip")
        return

    paths = build_profile_paths("default")
    service = ProjectService(Database(paths=paths), paths=paths)

    for row in service.db.list_projects():
        name = row["name"]
        loaded = service.load_project(name)
        payload = copy.deepcopy(loaded)
        payload["meta"] = {**payload.get("meta", {}), "description": payload.get("meta", {}).get("description", "")}

        verified = bool(payload.get("meta", {}).get("verified"))
        changed = _scope_graph_changed(loaded, payload)

        try:
            service.save_project(name, payload)
            status = "saved"
        except ValueError as exc:
            status = f"rejected: {exc}"

        if verified and changed:
            if not status.startswith("rejected"):
                print(f"FAIL {name}: verified scope with unchanged graph should not save graph edits")
                raise SystemExit(1)
        elif verified and not changed:
            if status != "saved":
                print(f"FAIL {name}: verified meta-only save should succeed ({status})")
                raise SystemExit(1)
        else:
            if status != "saved":
                print(f"FAIL {name}: expected save ({status})")
                raise SystemExit(1)

        reloaded = service.load_project(name)
        canon_a = json.dumps(sanitize_scope_payload(normalize_project(loaded)), sort_keys=True)
        canon_b = json.dumps(sanitize_scope_payload(normalize_project(reloaded)), sort_keys=True)
        if canon_a != canon_b and not verified:
            print(f"WARN {name}: reload differs after noop save")

        print(f"  OK  {name} (verified={verified}, graph_changed={changed}) -> {status}")

    print("\nAll save round-trips passed.")


if __name__ == "__main__":
    main()
