# Xray / Jira integration

Synthetix can publish scope step run statuses to **Xray** as a **Test Execution**.

Supported providers:

- **Jira Cloud** — Xray Cloud REST v2 (`authenticate` + `import/execution`)
- **Jira Data Center / Server** — Raven REST (`/rest/raven/1.0/import/execution`)

## Configure

1. Open **Settings → Xray / Jira**
2. Choose provider, set project key, credentials
3. Enable integration and **Test connection**
4. In the graph: **Import / Export → Xray** → preview / publish a scope

### Cloud credentials

Create an API Key in Xray Cloud global settings, then set:

- Client ID
- Client secret

Optional env overrides:

```bash
QA_GRAPH_XRAY_PROVIDER=cloud
QA_GRAPH_XRAY_ENABLED=true
QA_GRAPH_XRAY_PROJECT_KEY=QA
QA_GRAPH_XRAY_CLIENT_ID=...
QA_GRAPH_XRAY_CLIENT_SECRET=...
```

### Data Center credentials

- Jira base URL (e.g. `https://jira.company.local`)
- Bearer PAT **or** basic username + API token/password

```bash
QA_GRAPH_XRAY_PROVIDER=datacenter
QA_GRAPH_XRAY_JIRA_BASE_URL=https://jira.company.local
QA_GRAPH_XRAY_AUTH_TYPE=token
QA_GRAPH_XRAY_API_TOKEN=...
QA_GRAPH_XRAY_PROJECT_KEY=QA
```

Config file (per workspace): `{data_dir}/integrations/xray.json`

## API

| Method | Path | Purpose |
|--------|------|---------|
| GET/PUT | `/api/xray/config` | Read/save settings (secrets masked on GET) |
| POST | `/api/xray/test-connection` | Auth check |
| POST | `/api/xray/preview` | `{ "scope": "name" }` dry-run |
| POST | `/api/xray/publish` | `{ "scope": "name", "persistKeys": true }` |

## Mapping

| Synthetix | Xray |
|-----------|------|
| Step (`pass`/`fail`/`blocked`/`not_run`) | Test run `PASSED`/`FAILED`/`BLOCKED`/`TODO` |
| Step without `xrayTestKey` | Created via `testInfo` (Manual) |
| Step with `xrayTestKey` | Linked existing Test |
| Scope `meta.xray` | Last execution key + provider |

## Notes

- Publish creates/updates an execution from current statuses; it does not sync the graph live from Xray.
- DC endpoints may vary by Xray version; the client tries Raven 1.0 then 2.0.
- Prefer env vars for secrets in CI; the Settings UI is for local/workspace use.
