"""Verify all frontend JS modules are served and collect import tree."""

from __future__ import annotations

import re
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:5000"


def fetch(path: str) -> str:
    with urllib.request.urlopen(f"{BASE}/{path}") as resp:
        return resp.read().decode("utf-8")


def collect_imports(path: str, seen: set[str] | None = None) -> set[str]:
    seen = seen or set()
    if path in seen:
        return seen
    seen.add(path)
    try:
        code = fetch(path)
    except urllib.error.HTTPError as exc:
        print(f"HTTP {exc.code}: {path}")
        return seen
    for imp in re.findall(r'from "\./([^"]+\.js)"', code):
        collect_imports(f"js/{imp}", seen)
    return seen


def main() -> None:
    modules = sorted(collect_imports("js/app.js"))
    print(f"Import tree: {len(modules)} modules")
    failed = []
    for mod in modules:
        try:
            body = fetch(mod)
            if not body.strip():
                failed.append((mod, "empty"))
        except Exception as exc:  # noqa: BLE001
            failed.append((mod, str(exc)))
    if failed:
        print("Failures:")
        for mod, err in failed:
            print(f"  {mod}: {err}")
    else:
        print("All modules OK")


if __name__ == "__main__":
    main()
