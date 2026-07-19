# Jira & Xray integrations

Synthetix exposes **two separate integrations** under Settings → Integrations:

| Integration | Purpose |
|-------------|---------|
| **Jira** | Connect to Jira Cloud/DC, resolve issue keys, browse URLs |
| **Xray** | Publish scopes to Xray Test Executions (Cloud API keys or Raven on DC) |

They do **not** replace each other. Synthetix remains a design / structure tool; Jira is for issue linking, Xray for test-management sync.

## Jira

Config file: `{data_dir}/integrations/jira.json`

| Method | Path | Purpose |
|--------|------|---------|
| GET/PUT | `/api/jira/config` | Settings (secrets masked on GET) |
| POST | `/api/jira/test-connection` | Auth check |
| GET | `/api/jira/issues/<key>` | Resolve issue summary / browse URL |

Env overrides: `QA_GRAPH_JIRA_ENABLED`, `QA_GRAPH_JIRA_BASE_URL`, `QA_GRAPH_JIRA_USERNAME` / `QA_GRAPH_JIRA_EMAIL`, `QA_GRAPH_JIRA_API_TOKEN`, `QA_GRAPH_JIRA_PROVIDER`, …

Cloud auth is typically **email + API token** (basic). DC often uses a **PAT** (Bearer).

## Xray

Config file: `{data_dir}/integrations/xray.json`

| Method | Path | Purpose |
|--------|------|---------|
| GET/PUT | `/api/xray/config` | Settings |
| POST | `/api/xray/test-connection` | Auth check |
| POST | `/api/xray/preview` | Dry-run publish summary |
| POST | `/api/xray/publish` | Import execution |

- **Cloud**: Xray API Key (`clientId` / `clientSecret`)
- **Data Center**: by default **reuses the Jira integration** connection (`useJiraConnection: true`). You can override with dedicated Raven credentials.

Env: `QA_GRAPH_XRAY_*` (see previous docs), plus `QA_GRAPH_XRAY_USE_JIRA`.

UI publish: Import / Export → **Xray** tab.

## Mapping reminder

| Synthetix | Xray |
|-----------|------|
| Step without `xrayTestKey` | Created via `testInfo` |
| Step with `xrayTestKey` | Linked Test |
| `meta.xray` | Last execution metadata |
