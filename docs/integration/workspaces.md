# Workspaces

Synthetix is **local-first**: each **workspace profile** has its own SQLite database and attachments folder. There is no shared multi-user server database.

## Profile header

```http
X-Data-Game-Profile: qa_alice
```

| Value | Effect |
|-------|--------|
| omitted / `default` | `data/data_game.db` |
| `qa_alice` | `data/profiles/qa_alice/` |

Header name constant: `X-Data-Game-Profile` ([`backend.profile_context`](../reference/profile-context.md)).

!!! warning "Pinned paths"
    If `QA_GRAPH_DB` or `QA_GRAPH_DATA_DIR` is set, the multi-profile UI is disabled and all requests use that fixed data directory.

## List / create / delete

```bash
curl -s http://127.0.0.1:5000/api/workspace/profiles

curl -s -X POST http://127.0.0.1:5000/api/workspace/profiles \
  -H "Content-Type: application/json" \
  -d "{\"name\": \"qa_alice\"}"

curl -s -X DELETE http://127.0.0.1:5000/api/workspace/profiles/qa_alice
```

`default` cannot be deleted. You cannot delete the profile that is currently active.

## Merge from another workspace

Merge copies selected scopes (and **sidebar folders**) from a source profile into the **active** profile.

```bash
# Preview (stages a temporary bundle session)
curl -s -X POST http://127.0.0.1:5000/api/workspace/merge/preview \
  -H "Content-Type: application/json" \
  -H "X-Data-Game-Profile: default" \
  -d "{\"sourceProfile\": \"qa_alice\"}"
```

Response includes `bundleId`, `folderCount`, and a diff tree. Apply with the same flow as team bundles:

```bash
curl -s -X POST http://127.0.0.1:5000/api/export/bundle/apply \
  -H "Content-Type: application/json" \
  -d "{\"bundleId\": \"<id>\", \"selectedIds\": []}"
```

!!! tip "Folders on merge"
    For workspace merges, sidebar layout from the source is applied even when unchanged scopes stay unchecked — so folder organization is preserved.

## Scope layout (folders)

```bash
curl -s http://127.0.0.1:5000/api/workspace/scope-layout

curl -s -X PUT http://127.0.0.1:5000/api/workspace/scope-layout \
  -H "Content-Type: application/json" \
  -d "{\"layout\": {\"version\": 1, \"tree\": [], \"collapsedFolderIds\": []}}"
```

Layout shape is documented in [`backend.services.scope_layout_service`](../reference/services-scope-layout.md).
