# Integration overview

Synthetix exposes a **local HTTP API** (Flask). Any script, CI job, or internal tool can talk to a running instance.

## :material-web: Base URL

| Context | Base URL |
|---------|----------|
| :material-laptop: Local default | `http://127.0.0.1:5000` |
| :fontawesome-brands-docker: Docker | `http://localhost:5000` |

All JSON API routes live under `/api/...`. The UI is served at `/`, `/read.html`, and `/settings.html`.

## :material-shield-key: Authentication

There is **no SSO / login**. Isolation uses **workspace profiles**:

```http
X-Data-Game-Profile: qa_alice
```

Omit the header (or send `default`) for the default workspace. See [Workspaces](workspaces.md).

## :material-lightning-bolt: Typical patterns

1. :material-file-excel: **Export for reporting** — Excel / automation export in CI
2. :material-zip-box: **Sync between machines** — team bundle ZIP preview + apply
3. :material-robot: **Automation handoff** — automation JSON into your framework
4. :material-database-clock: **Backup** — `/api/backup` list / create / download
5. :material-jira: **Jira & Xray** — separate integrations for issues and test sync ([guide](xray-jira.md))

## :material-tag: Version check

```bash
curl -s http://127.0.0.1:5000/api/version
```

```json
{"version": "1.0.1"}
```

## Next

- :material-api: [REST API catalogue](rest-api.md)
- :material-account-multiple: [Workspaces & merge](workspaces.md)
- :fontawesome-brands-docker: [Bundles & Excel](bundles-excel.md)
- :material-language-python: [Python module reference](../reference/index.md)
