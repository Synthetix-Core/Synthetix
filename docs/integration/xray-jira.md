# Jira & Xray integrations

Synthetix exposes **two separate integrations** under Settings → Integrations:

| Integration | Purpose |
|-------------|---------|
| **Jira** | Create / update issues from steps & modules; link related tickets |
| **Xray** | One **Manual Test per module** (all steps, data, dependencies inside) |

They do **not** replace each other. Use the **Sync** card in the Edit panel (not Import / Export).

## Jira

Config: `{data_dir}/integrations/jira.json`

| Method | Path | Purpose |
|--------|------|---------|
| GET/PUT | `/api/jira/config` | Settings |
| POST | `/api/jira/test-connection` | Auth check |
| GET | `/api/jira/issues/<key>` | Lookup |
| POST | `/api/jira/issues/sync` | Create if unlinked; update if `jiraIssueKey` set |

**Sync card → Jira Upload / Update** stores `jiraIssueKey` on the node. Description includes overview, details, test data, dependencies, and related issue keys. Related tickets in the same scope are linked with Jira **Relates**.

## Xray

Config: `{data_dir}/integrations/xray.json`

| Method | Path | Purpose |
|--------|------|---------|
| GET/PUT | `/api/xray/config` | Settings |
| POST | `/api/xray/test-connection` | Auth check |
| POST | `/api/xray/modules/sync` | Create/update **one module** as one Xray Test |
| POST | `/api/xray/publish` | Optional: publish all modules in a scope |

### Mapping (important)

| Synthetix | Xray |
|-----------|------|
| **1 module** (N steps) | **1 Manual Test** with N Manual steps |
| Step data / notes / deps | Inside each Manual step (`action` / `data` / `result`) |
| Module `xrayTestKey` | Reused on Update (no duplicate Tests) |

A module with 96 steps → **1** Xray Test (96 steps inside), not 96 tickets.

### How to use

1. Settings → Xray → enable, **project key** = `XSP` (not `XSP-11`), API keys → Test connection  
2. Open a **module** (or a step inside it)  
3. Sync → **Xray Upload** (first time) or **Update** (if already linked)  
4. Key is stored on the module (`overview` node + `subProjects[slug].meta`)

Import / Export no longer contains an Xray tab.

### Test Plan key

Optional field for a Test Plan issue (e.g. `XSP-11`). Never put that value in **Project key**.
