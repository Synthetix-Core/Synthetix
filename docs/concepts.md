# Concepts

## :material-file-tree: Hierarchy

```mermaid
flowchart TB
  scope[Test scope]
  overview[Overview canvas]
  module[Test module]
  steps[Step graph]
  sheet[Test data sheet]

  scope --> overview
  overview --> module
  module --> steps
  steps --> sheet
```

| Term | Meaning |
|------|---------|
| **Test scope** | One project / suite stored in SQLite (name, meta, graphs) |
| **Overview** | Top-level canvas of **modules** and links between them |
| **Module** | A functional area; opens into its own step graph |
| **Step** | A node (action, input, assertion, UI target, exit, …) |
| **Dependency** | Directed link between steps or modules |
| **Workspace profile** | Isolated data directory / DB per QA or environment |

## Step types (examples)

| Type | Role |
|------|------|
| Feature / step | Generic test step |
| UI action | Click, navigate, interact |
| Test input | Data entry value |
| UI target | Coordinates / element target |
| Assertion | Expected result |
| Module exit (`output`) | Cross-module handoff targets |

## Dependency types

| Type | Meaning |
|------|---------|
| **Blocking** | Target cannot run until source completes |
| **Optional** | Soft ordering |
| **Suggested** | Recommended path |
| **Parallel** | Can run at the same time |
| **Conditional** | Target runs only if source passes |
| **Fallback** | Alternative when source fails |
| **Exclusive** | One branch or the other — not both |

!!! note "One link per pair"
    The editor allows at most **one** arrow between two nodes (either direction). Duplicate or reverse links are rejected.

## Storage

- Default DB: `data/data_game.db` (gitignored)
- Named profiles: `data/profiles/<name>/`
- Attachments (screenshots): per-workspace `attachments/` folder
- Sidebar folder layout: `.scope-layout.json` in the workspace data dir

## What is *not* a content change

Moving nodes on the canvas (reorganization) is persisted quietly and does **not** count as unsaved content edits. Adding/removing nodes, editing the **Edit** panel, or changing links **does**.
