#!/usr/bin/env python3
"""Audit frontend: HTML ids vs JS references and button wiring."""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "frontend"
INDEX = FRONTEND / "index.html"

def main() -> None:
    html = INDEX.read_text(encoding="utf-8")
    ids_in_html = set(re.findall(r'\bid="([^"]+)"', html))

    js_files = sorted((FRONTEND / "js").glob("*.js"))
    refs: set[str] = set()
    button_handlers: list[str] = []

    duplicate_imports: list[str] = []

    for path in js_files:
        text = path.read_text(encoding="utf-8")
        seen_imports: set[str] = set()
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped.startswith("import ") or " from " not in stripped:
                continue
            if stripped in seen_imports:
                duplicate_imports.append(f"{path.name}: {stripped}")
            seen_imports.add(stripped)
        refs.update(re.findall(r'getElementById\(["\']([^"\']+)["\']\)', text))
        refs.update(re.findall(r'getElementById\(`([^`]+)`\)', text))
        for match in re.finditer(r'getElementById\(["\']([^"\']+)["\']\)\.onclick', text):
            button_handlers.append(match.group(1))
        for match in re.finditer(r'ui\.(\w+)\.onclick', text):
            button_handlers.append(f"ui.{match.group(1)}")

    other_html_ids: set[str] = set()
    for extra in ("settings.html", "read.html"):
        extra_path = FRONTEND / extra
        if extra_path.exists():
            other_html_ids.update(re.findall(r'\bid="([^"]+)"', extra_path.read_text(encoding="utf-8")))

    missing = sorted(refs - ids_in_html - other_html_ids)

    print("=== Duplicate import lines (fatal in browsers) ===")
    if duplicate_imports:
        for item in duplicate_imports:
            print(f"  DUPLICATE: {item}")
    else:
        print("  None")

    print("\n=== Missing DOM ids in index.html ===")
    if missing:
        for item in missing:
            print(f"  MISSING: {item}")
    else:
        print("  None")

    ui_map = {
        "btnAddNode": "btn-add-node",
        "btnAddSubproject": "btn-add-subproject",
        "btnOverview": "btn-overview",
        "btnNavOverview": "btn-nav-overview",
    }
    print("\n=== UI object button refs ===")
    for ui_key, dom_id in ui_map.items():
        status = "OK" if dom_id in ids_in_html else "MISSING"
        print(f"  {ui_key} -> #{dom_id}: {status}")

    print("\n=== Direct onclick bindings (sample) ===")
    critical = [
        "btn-new-project", "btn-export", "btn-save", "btn-add-edge",
        "btn-fit", "btn-search", "btn-duplicate-scope", "modal-close",
    ]
    for bid in critical:
        print(f"  #{bid}: {'OK' if bid in ids_in_html else 'MISSING'}")

    if missing or duplicate_imports:
        sys.exit(1)
    print("\nAudit passed.")


if __name__ == "__main__":
    main()
