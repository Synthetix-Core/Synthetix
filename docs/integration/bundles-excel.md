# Bundles & Excel

## Team bundle (ZIP)

Portable sync between users/machines: scopes + screenshots + optional sidebar layout.

### Export

```bash
curl -s -X POST http://127.0.0.1:5000/api/export/bundle \
  -H "Content-Type: application/json" \
  -d "{\"scopes\": null}" \
  -o team_bundle.zip
```

Omit `scopes` or pass `null` to export all; or pass a list of scope names.

ZIP layout:

```text
data_game_team_bundle_<timestamp>.zip
├── manifest.json
├── scope-layout.json
├── scopes/
│   └── <name>.json
└── attachments/
    └── <file>.png
```

### Preview & apply

```bash
curl -s -X POST http://127.0.0.1:5000/api/export/bundle/preview \
  -F "file=@team_bundle.zip"

curl -s -X POST http://127.0.0.1:5000/api/export/bundle/apply \
  -H "Content-Type: application/json" \
  -d "{\"bundleId\": \"<id>\", \"selectedIds\": [\"scope:my_scope\"]}"
```

Diff statuses: **new**, **modified**, **unchanged**. You can apply a whole scope or granular step/link ids.

Implementation: [`backend.services.bundle_service`](../reference/services-bundle.md).

## Excel export / import

Styled workbook — one sheet per scope, plus a hidden `_META` sheet for round-trip.

```bash
curl -s -X POST http://127.0.0.1:5000/api/export/excel \
  -H "Content-Type: application/json" \
  -d "{\"scopes\": [\"my_regression\"]}" \
  -o export.xlsx

curl -s -X POST http://127.0.0.1:5000/api/export/excel/import \
  -F "file=@export.xlsx"
```

See [`backend.services.export_service`](../reference/services-export.md).

## Automation export

```bash
curl -s -X POST http://127.0.0.1:5000/api/export/automation \
  -H "Content-Type: application/json" \
  -d "{\"scopes\": [\"my_regression\"], \"format\": \"json\"}" \
  -o automation.json
```

Format id: `data-game-automation/1.0`.
