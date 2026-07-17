<p align="center">
  <img src="frontend/assets/logo-icon.svg" alt="SYNTHETIX" width="400">
</p>

<p align="center">
  <strong>Map QA test data and flows as an interactive graph</strong><br>
  Local-first · Visual · Structured test sheets
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.0.9-0d9488?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZmlsbD0iI2ZmZiIgZD0iTTEyIDJMMTMuMDkgOC4yNkwyMCA5TDEzLjA5IDE1Ljc0TDEyIDIyTDEwLjkxIDE1Ljc0TDQgOUwxMC45MSA4LjI2TDEyIDJaIi8+PC9zdmc+" alt="Version">
  <a href="https://ashraf-khabar.github.io/Synthetix/"><img src="https://img.shields.io/badge/docs-GitHub_Pages-0d9488?style=for-the-badge" alt="Docs"></a>
  <a href="https://hub.docker.com/r/akaax/synthetix"><img src="https://img.shields.io/badge/docker-akaax%2Fsynthetix-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Hub"></a>
  <img src="https://img.shields.io/badge/python-3.11+-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python">
  <img src="https://img.shields.io/badge/flask-3.0-000000?style=for-the-badge&logo=flask&logoColor=white" alt="Flask">
  <img src="https://img.shields.io/badge/storage-SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite">
  <img src="https://img.shields.io/badge/frontend-vanilla_JS-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black" alt="JavaScript">
</p>

---

## Documentation

Full product & integration docs (MkDocs Material) are published on **GitHub Pages**:

**[https://ashraf-khabar.github.io/Synthetix/](https://ashraf-khabar.github.io/Synthetix/)**

Build locally:

```bash
pip install -r requirements.txt
pip install -r requirements-docs.txt
mkdocs serve
```

Open **http://127.0.0.1:8000**. Source lives in `docs/`; CI deploys via `.github/workflows/docs.yml`.

---

## What is SYNTHETIX?

**SYNTHETIX** is a local web application for QA teams who need more than a spreadsheet and more clarity than a flat test case list.

Instead of writing scenarios as isolated rows, you model them as a **graph**:

- each **test step** is a node on a canvas
- each **dependency** is a link between steps (blocking, parallel, conditional…)
- each step carries a structured **test data sheet** (inputs, UI targets, actions, assertions)

Think of it as a **SYNTHETIX**: you build the map of how test data and actions flow through your product.

<p align="center">
  <img src="frontend/assets/logo-icon.svg" alt="SYNTHETIX icon" width="200">
</p>

---

## Why SQLite?

SYNTHETIX stores all test scopes in a **SQLite** database (`data/data_game.db`).

| | JSON files (before) | SQLite (now) |
|---|---------------------|--------------|
| **Integrity** | File can be corrupted by partial writes | ACID transactions — save is all-or-nothing |
| **Concurrency** | Risky if two saves overlap | WAL mode handles concurrent reads/writes safely |
| **Reliability** | Manual repair needed for bad JSON | Single database file, validated on read |
| **Backup** | Many `.json` files | One file to copy |
| **Migration** | — | Existing JSON files in `data/projects/` are imported automatically on first run |

SQLite is built into Python — **no extra dependency**. For a local QA tool, it is the sweet spot between simple files and a full server database.

---

## Use cases

### 1. Regression suite for a release

**Situation:** You are testing a product release with several functional areas grouped as test modules.

**How SYNTHETIX helps:**

1. Create a test scope for your release
2. On the **overview**, add modules for each functional area
3. Link modules with dependencies (blocking, parallel, etc.)
4. Double-click a module → build steps: actions, inputs, assertions
5. Fill **test data sheets** per step
6. Save — everything persists in SQLite

**Outcome:** One visual map of the whole release, not scattered Excel tabs.

---

### 2. UI automation handoff

**Situation:** Manual QA defines flows; automation engineers need coordinates, actions, and expected values.

**How SYNTHETIX helps:**

1. Create steps typed as **UI target** (x/y coordinates) and **UI action** (click, navigate)
2. Add **Assertion** steps with expected results
3. Use **Read** view or the full read page for a clean test-sheet layout
4. Share a **team bundle** ZIP (scopes + screenshots) or export scope data with your team

**Outcome:** Test data and flow order in one place, readable by humans and easy to transcribe into scripts.

---

### 3. Complex flows with branches

**Situation:** A scenario has parallel paths, optional steps, or fallback behaviour.

**How SYNTHETIX helps:**

- **Parallel** — two steps can run independently
- **Conditional** — step B runs only if step A passes
- **Fallback** — alternative path when step A fails
- **Exclusive** — either one branch or the other from the same step, never both
- **Optional / Suggested** — recommended but not strict order

**Outcome:** Dependencies are explicit on the graph, not buried in prose.

---

### 4. Multi-module product map

**Situation:** A large product has separate test flows per area, but areas depend on each other.

**How SYNTHETIX helps:**

1. **Overview graph** = modules as nodes
2. Each module opens its own **step graph**
3. Navigate with breadcrumbs: scope name › Overview › module name

**Outcome:** Zoom out to see the product map; zoom in to edit step-level data.

---

### 5. Solo QA notebook

**Situation:** One tester tracks personal exploratory flows and reusable data sets.

**How SYNTHETIX helps:**

- Fast step creation (toolbar **Step**, double-click canvas)
- Tags and notes per step
- Auto-save (configurable in **Settings**)
- 11 color themes including Dark mode

**Outcome:** A living notebook that stays structured as it grows.

---

## Core concepts

| Term | Meaning |
|------|---------|
| **Test scope** | Test perimeter — product, release, or campaign |
| **Test module** | Sub-area inside a scope, shown on the overview graph |
| **Test step** | One node in a module's flow graph |
| **Dependency** | Link between two steps defining order or constraint |
| **Test data sheet** | Structured fields on a step: inputs, coordinates, actions, expected results |

### Step types

| Type | Purpose |
|------|---------|
| **Feature** | Functional area under test |
| **Test step** | General flow step |
| **UI action** | Click, navigation, interaction |
| **Test input** | Data entry value |
| **UI target** | Screen coordinates / element target |
| **Assertion** | Expected result check |

### Dependency types

| Type | Meaning |
|------|---------|
| **Blocking** | Target cannot run before source completes |
| **Optional** | Soft ordering |
| **Suggested** | Recommended path |
| **Parallel** | Steps can run at the same time |
| **Conditional** | Target runs only if source passes |
| **Fallback** | Alternative when source fails |
| **Exclusive** | One branch or another from the same step — not both in one run |

---

## Quick start

### Requirements

- Python **3.11+**
- pip

### Install & run

```powershell
pip install -r requirements.txt
python app.py
```

Open **[http://127.0.0.1:5000](http://127.0.0.1:5000)**

On first launch, any legacy JSON files in `data/projects/` are **automatically imported** into SQLite.

### Presentation site

A standalone marketing / demo site lives in **`presentation-site/`** (features, setup Git & Docker, Docker Hub guide). Open `presentation-site/index.html` or run `python -m http.server 8080` inside that folder.

### Docker (quick start)

```powershell
docker pull akaax/synthetix:latest
docker compose up -d
```

Or see **[DOCKERHUB.md](DOCKERHUB.md)** for full usage, environment variables, and volume backup.

### First workflow (5 minutes)

1. Click **New test scope** → choose a name
2. Click **Module** → add your modules
3. Drag **+** handles to connect modules
4. **Double-click** a module → add steps with **Step**
5. Select a step → fill the **Test data sheet** on the right
6. **Save** (or wait for auto-save)
7. Open **Settings** to pick a theme, tune the editor, and set defaults

### Keyboard & selection

| Action | Shortcut |
|--------|----------|
| Save | `Ctrl+S` |
| Search in scope | `Ctrl+F` |
| Undo | `Ctrl+Z` |
| Redo | `Ctrl+Y` or `Ctrl+Shift+Z` |
| Delete selection | `Delete` |
| Multi-select steps | `Ctrl+Click` |
| Cancel link mode / close dialog | `Escape` |

---

## Productivity features

### Search (`Ctrl+F`)

Search the **active test scope** across:

- Step and module names
- Notes, tags, descriptions
- Section titles and field labels / values

Results jump to the right module and open the step editor.

### Duplicate

| Target | How |
|--------|-----|
| **Test scope** | Sidebar → **Duplicate scope** → new name |
| **Test module** | Overview → select one module → toolbar **Duplicate** |
| **Test step(s)** | Inside a module → select step(s) → toolbar **Duplicate** |

Copies include test data sheets and internal dependencies between duplicated steps. New UUIDs are generated automatically.

### Undo / Redo

Local undo history (up to 50 steps) for graph edits, form changes, duplicates, and deletions.

- Toolbar **Undo** / **Redo**
- `Ctrl+Z` / `Ctrl+Y`

Undo is per open scope session and resets when you switch scopes.

### Execution status

Each test step can be marked:

| Status | Meaning |
|--------|---------|
| **Not run** | Default — not executed yet |
| **Pass** | Step passed |
| **Fail** | Step failed |
| **Blocked** | Could not run (dependency, env, data…) |

Status appears as a colored border and badge on the graph, in the step editor, and in **Read** view. Useful for tracking a manual test run without a full test management system.

### Scope templates

When creating a new test scope, pick a **template**:

| Template | Contents |
|----------|----------|
| **Empty scope** | Blank canvas |
| **Standard regression** | Two modules with linked steps and empty test data fields |
| **Smoke test** | Minimal 3-step happy path |

Templates pre-fill modules, steps, dependencies, and an initial journal entry.

### Automation export

**Export / Import → Automation** tab exports selected scopes as:

| Format | Output |
|--------|--------|
| **Structured JSON** | `data-game-automation/1.0` — modules, steps, fields, run status |
| **Playwright** | `.spec.ts` starter with step metadata as comments |
| **Cypress** | `.cy.js` starter with step metadata as comments |

Multiple scopes → ZIP of spec files (Playwright / Cypress).

### Scope journal & coverage

When no step is selected (scope overview panel):

- **Release / sprint** label stored in scope meta
- **CI pipeline URL** field (reserved for future CI linking)
- **Scope journal** — changelog entries per release
- **Coverage** — pass count, % executed, module count from step run statuses

Coverage fields appear only in the scope panel — not when viewing a step in **Read** mode.

### Test data sheet — drag to reorder

In the step **Edit** panel, reorder test data without copy-paste:

- Drag **sections** by the grip handle in the section header
- Drag **fields** by the grip handle on each field row

Order is saved with the step and reflected in **Read** view and Excel export.

### Read view extras

| Feature | Description |
|---------|-------------|
| **Visibility locks** | In **Edit**, lock icons beside tags, notes, and module description control what appears in **Read** |
| **Screenshot lightbox** | Click a screenshot thumbnail to open fullscreen preview with zoom, pan, and fit controls |

### Excel export / import

**Export / Import → Excel** produces a styled, readable workbook — one sheet per test scope:

- Coloured header blocks (scope, overview, each module) with merged title rows
- **Overview** — modules and inter-module links
- **Per module** — steps (type tint), test data with merged step/section cells, enlarged screenshots in Value
- Hidden `_META` sheet for round-trip import

Verified by `scripts/verify_excel_roundtrip.py` (labels, tags, notes, typed fields, dependencies).

### Team bundle (share scopes between users)

**Export / Import → Team bundle** exports a portable **ZIP folder** for sharing complete test scopes with another SYNTHETIX user — including screenshots attached to test data fields.

#### Export

1. Open **Export / Import** → **Team bundle** tab
2. Leave **Export all scopes** checked, or uncheck it and pick specific scopes
3. Click **Export team bundle (.zip)**

#### ZIP contents

```
data_game_team_bundle_<timestamp>.zip
├── manifest.json              # format version, scope list, attachment index
├── scopes/
│   ├── SCOPE_A.json           # full graph JSON for one scope
│   └── SCOPE_B.json
└── attachments/
    ├── abc123.png             # screenshot files referenced in test data
    └── def456.png
```

#### Import with diff review

1. **Team bundle** tab → choose the `.zip` file
2. A review dialog opens with a **tree** of incoming changes:
   - **Scope** → scope settings → overview → **modules** → **steps** / **links**
   - Status per item: **New**, **Modified**, **Unchanged**, **Removed**
3. Use **Select all** or **Changed only**, then tick only what you want to apply
4. Click **Apply selected changes**

Granular import: you can accept a whole scope, a single module, or individual steps and dependencies without overwriting unrelated work.

The diff ignores cosmetic noise (sub-pixel canvas positions, default viewer-visibility flags, empty vs missing text) so a **Save** without real edits followed by re-importing your own bundle should show **Unchanged**, not false modifications.

Included in each scope JSON: **overview module groups** (`overview.groups` — rectangles grouping test modules on the overview canvas), **step groups** inside each module (`groups` — rectangles grouping steps), **module exit nodes** (`output` type with cross-module targets inside each module’s internal flow), and screenshots.

**Overview vs exit nodes:** module-to-module arrows on the **overview** canvas are stored separately in `overview.edges` (manual links only). **Exit nodes** live only inside a module’s step graph and store their targets in `targets` — they do **not** create or replace overview links. The bundle export strips legacy synthesized overview edges (`xmod:*`); the diff tree shows exit targets as **Module exit → &lt;module&gt; (dependency)**.

#### Typical team workflow

| Step | Who | Action |
|------|-----|--------|
| 1 | Tester A | Builds scopes, attaches screenshots, exports team bundle |
| 2 | Tester B | Imports bundle, reviews the tree, applies selected changes |
| 3 | Both | Keep using local SQLite; re-export / re-import when syncing again |

Unlike copying `data_game.db` (all-or-nothing), the team bundle lets each person **choose** which scopes and steps to merge.

---

## Enterprise architecture (no SSO)

SYNTHETIX is **local-first**: there is no shared login or central server database. For teams, separation and sync are handled by **workspace profiles**, **verified scope locks**, and **team bundles**.

### Logical architecture

```mermaid
flowchart TB
    subgraph browser [Browser]
        UI[Graph editor UI]
        LS[localStorage: active workspace profile]
        SS[sessionStorage: verified unlock per scope]
    end

    subgraph flask [Flask API]
        RT[runtime.py — profile resolution]
        PS[ProjectService]
        EX[Export / bundle services]
    end

    subgraph storage [Per-workspace storage]
        D1[(data/SYNTHETIX.db)]
        A1[attachments/]
        D2[(data/profiles/qa_alice/SYNTHETIX.db)]
        A2[profiles/qa_alice/attachments/]
    end

    UI -->|X-SYNTHETIX-Profile header| RT
    LS --> UI
    SS --> UI
    RT --> PS
    RT --> EX
    PS --> D1
    PS --> D2
    EX --> A1
    EX --> A2
```

| Layer | Responsibility |
|-------|----------------|
| **Frontend** | Sends `X-SYNTHETIX-Profile` on every API call; stores active profile in `localStorage`; optional verified-unlock flag per scope in `sessionStorage` |
| **runtime.py** | Resolves profile from header or env; caches `Database` / `AttachmentService` per profile per process |
| **profile_context.py** | Maps profile name → isolated `data_dir` (DB, attachments, bundle staging) |
| **project_service.py** | Business rules: verified scope graph lock unless `?editVerified=1` |
| **bundle_service.py** | Portable ZIP sync between workspaces / teammates |

### Workspace profiles

Each profile is an **isolated data directory** with its own SQLite file and attachments:

| Profile | Data directory |
|---------|----------------|
| `default` | `data/` |
| `qa_alice` | `data/profiles/qa_alice/` |

Switch the active workspace in **Settings → Workspace**. The app reloads and all scopes, screenshots, and exports use that profile only.

**Recommended enterprise pattern:**

| Role | Setup |
|------|--------|
| Each QA | Own workspace profile (or own machine + default `data/`) |
| Team lead | Read-only shared instance optional; writers use separate profiles |
| Sync | **Team bundle** export/import — never share one writable `data_game.db` over the network |

Docker / fixed deployment: set `QA_GRAPH_DATA_DIR` or `QA_GRAPH_DB` to pin a single workspace (profile switching disabled in Settings).

### Verified scope lock

A scope marked **Verified** in the scope panel protects **graph content** (modules, steps, dependencies, test data layout):

- Meta edits still allowed: description, release, journal, verification flag
- Graph edits, delete, and rename are rejected by the API unless editing is unlocked
- In the UI: **Unlock editing** on the scope panel → saves include `?editVerified=1` for this browser session
- **Re-lock** or mark as **Not verified** to end the session unlock

### Typical multi-QA workflow

```text
QA A (profile: qa_alice)          QA B (profile: qa_bob)
        │                                  │
        ├─ build scopes                    ├─ build scopes
        ├─ export team bundle ────────────►│ import + diff review
        │◄──────── export team bundle ─────┤
        └─ local SQLite only               └─ local SQLite only
```

No account system required — isolation is by **filesystem + profile**, collaboration by **bundle ZIP**.

### 100% offline

All frontend assets run without CDN after first install:

- `frontend/vendor/vis-network/` — graph library
- `frontend/vendor/lucide/` — icon font (woff2)

No Google Fonts — system UI fonts only.

---

## Roadmap (planned)

| Priority | Feature |
|----------|---------|
| **Later** | **Multi-user** — network share, locks, sync |
| **Later** | **CI integration** — bind a scope to a pipeline run |
| **Later** | **Coverage metrics** — richer dashboards (% modules, trends) |

---

## Project structure

```
data_game/
├── app.py                      # Entry point
├── backend/
│   ├── app_factory.py          # Flask app
│   ├── config.py               # Paths, version, host/port
│   ├── profile_context.py      # Workspace profile paths + validation
│   ├── runtime.py              # Request-scoped DB / services per profile
│   ├── db/
│   │   └── database.py         # SQLite layer + JSON migration
│   ├── routes/
│   │   ├── projects.py         # REST API
│   │   ├── workspace.py        # Profile list / create / active
│   │   ├── attachments.py      # Screenshot uploads
│   │   └── export.py           # Excel, automation, team bundle
│   └── services/
│       ├── project_service.py  # Business logic + verified lock
│       ├── bundle_service.py   # Team bundle export / import / diff
│       ├── export_service.py   # Excel export
│       └── import_service.py   # Excel import
├── frontend/
│   ├── assets/                 # Logo SVG files
│   ├── css/
│   ├── js/
│   │   ├── app.js              # Main orchestrator
│   │   ├── api.js              # REST client (+ profile header)
│   │   ├── profile-store.js    # Workspace profile + verified unlock state
│   │   ├── clone-utils.js      # Duplicate scope / module / step
│   │   ├── history-manager.js  # Undo / redo stack
│   │   ├── scope-search.js     # In-scope search
│   │   ├── scope-templates.js  # Regression / smoke templates
│   │   ├── scope-changelog.js  # Release journal helpers
│   │   ├── coverage-metrics.js # Step execution stats
│   │   ├── export-modal.js     # Excel + automation + team bundle UI
│   │   ├── bundle-import.js    # Team bundle diff tree + apply
│   │   ├── image-lightbox.js   # Screenshot zoom preview
│   │   ├── viewer-visibility.js # Read-view field locks
│   │   └── run-status.js       # Pass / fail / blocked statuses
│   └── vendor/                 # Offline vis-network + Lucide
│   ├── index.html              # Main graph editor
│   ├── read.html               # Read-only step view
│   └── settings.html           # User preferences + workspace
├── scripts/
│   ├── generate_logo.py        # Regenerate brand assets
│   ├── verify_app.py           # API smoke tests
│   └── verify_excel_roundtrip.py # Excel export/import audit
└── data/
    ├── data_game.db            # Default workspace SQLite (gitignored)
    ├── profiles/               # Named workspace profiles (gitignored)
    └── projects/               # Legacy JSON import folder (gitignored)
```

---

## Data storage

### SQLite schema

Each test scope is one row in the `projects` table:

| Column | Content |
|--------|---------|
| `name` | Unique scope id |
| `description` | Human-readable scope description |
| `graph_json` | Full graph: `meta`, `overview`, `subProjects` |
| `created_at` | ISO timestamp |
| `updated_at` | ISO timestamp |

### Graph JSON shape (inside SQLite)

```json
{
  "meta": { "name": "my_scope", "description": "", "createdAt": "...", "updatedAt": "..." },
  "overview": {
    "nodes": [{ "id": "...", "label": "Module_A", "type": "subproject", "slug": "module_a", "x": 0, "y": 0 }],
    "edges": [{ "from": "...", "to": "...", "dependency": "required" }]
  },
  "subProjects": {
    "module_a": {
      "meta": { "label": "Module_A" },
      "nodes": [{ "id": "...", "label": "Step_1", "type": "input", "runStatus": "pass", "sections": [] }],
      "edges": []
    }
  }
}
```

Legacy flat format (`nodes` + `edges` at root) is still supported and migrated to `subProjects.main` by the frontend.

---

## API

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/workspace/profiles` | List workspace profiles + active |
| `POST` | `/api/workspace/profiles` | Create profile `{ "name": "qa_alice" }` |
| `GET` | `/api/workspace/active` | Active profile paths (debug) |
| `GET` | `/api/projects` | List all test scopes |
| `GET` | `/api/projects/:name` | Load one scope |
| `POST` | `/api/projects/:name` | Save scope (`?editVerified=1` to edit verified graph) |
| `DELETE` | `/api/projects/:name` | Delete scope (`?editVerified=1` if verified) |
| `POST` | `/api/projects/:name/rename` | Rename scope (`?editVerified=1` if verified) |
| `POST` | `/api/export/bundle` | Export team bundle ZIP (`{ scopes: [...] }` or all) |
| `POST` | `/api/export/bundle/preview` | Upload ZIP → diff tree + `bundleId` session |
| `POST` | `/api/export/bundle/apply` | Apply selected items from staged bundle |

All mutating requests accept optional header **`X-Data-Game-Profile`** (`default` or e.g. `qa_alice`) to target an isolated workspace.

---

## Configuration

Environment variables (optional):

| Variable | Default | Description |
|----------|---------|-------------|
| `QA_GRAPH_HOST` | `127.0.0.1` | Bind address |
| `QA_GRAPH_PORT` | `5000` | Port |
| `QA_GRAPH_DEBUG` | `true` | Flask debug mode |
| `QA_GRAPH_DB` | `data/data_game.db` | SQLite file path (pins workspace; disables profile UI) |
| `QA_GRAPH_DATA_DIR` | `data/` | Data root (DB + attachments); alternative to `QA_GRAPH_DB` |
| `QA_GRAPH_PROFILE` | `default` | Server-side default profile when header omitted |

User preferences (browser `localStorage`) — see **Settings** page:

| Setting | Description |
|---------|-------------|
| Workspace profile | Active isolated database (`qa-graph-workspace-profile`) |
| Display name | Shown in export metadata (future use) |
| Auto-save | Save every 2 seconds when dirty |
| Confirm before leave | Warn when deselecting unsaved steps |
| Default dependency | Pre-selected link type for new edges |
| Default panel tab | Open steps in **Read** or **Edit** |
| Default step type | Type assigned to new steps from toolbar |
| Compact editor | Denser field layout in the step panel |
| Graph animations | Animate fit-to-view |
| Canvas grid | Dot grid behind the graph |
| Node editor mode | Right sidebar or popup |
| Sidebar collapsed | Start with narrow sidebar |
| Color theme | 11 built-in palettes (see below) |

### Color themes

Teal (default), Ocean, Forest, Violet, Rose, Amber, Sand, Slate, Midnight, Crimson, and Dark.

Cycle themes from the header palette button or pick one on the **Settings** page.

---

## Backup & portability

To back up all your test scopes, copy one file:

```
data/data_game.db
```

To move to another machine: copy the file, run the app, done.

To share **selected scopes** with a teammate (with screenshots): use **Team bundle** export/import instead of sending the whole database.

---

## Git & local data (not pushed)

Your test data stays **on your machine only**. The repository ignores all runtime files under `data/`:

| File / folder | In Git? | Purpose |
|---------------|---------|---------|
| `data/data_game.db` | **No** | Default workspace SQLite |
| `data/profiles/**` | **No** | Named workspace profiles (per-QA databases) |
| `data/*.db-wal`, `data/*.db-shm` | **No** | SQLite WAL journal files |
| `data/projects/*.json` | **No** | Legacy JSON import folder |
| `data/.gitkeep` | Yes | Keeps the empty folder in the repo |
| `data/projects/.gitkeep` | Yes | Keeps the import folder structure |

Only the **application code** is versioned. Each developer or machine creates its own `data/data_game.db` when running the app.

If you ever accidentally committed test data before this rule, remove it from tracking (without deleting local files):

```powershell
git rm --cached data/data_game.db
git rm --cached data/projects/*.json
```

---

## License

This project is open source under the **[MIT License](LICENSE)**.

You are free to use, modify, and distribute it, provided the license notice is included.

---

## Tech stack

| Layer | Technology |
|-------|------------|
| Backend | Python, Flask 3 |
| Database | SQLite 3 (WAL mode) |
| Frontend | HTML, CSS, vanilla JavaScript (ES modules) |
| Graph | [vis-network](https://visjs.github.io/vis-network/docs/network/) |
| Icons | Lucide |

---

<p align="center">
  <sub>SYNTHETIX v1.0.5 — QA test data & flow maps</sub>
</p>
