# Getting started

Get Synthetix running in a few minutes — from source or with Docker.

## Requirements

- :material-language-python: **Python 3.11+** and pip, **or**
- :fontawesome-brands-docker: **Docker** (image `akaax/synthetix`)

## Install

=== ":material-language-python: From source"

    ```bash
    git clone https://github.com/Ashraf-Khabar/Synthetix.git
    cd Synthetix
    pip install -r requirements.txt
    python app.py
    ```

    Open **[http://127.0.0.1:5000](http://127.0.0.1:5000)**.

    On first launch, legacy JSON files under `data/projects/` (if any) are imported into SQLite automatically.

=== ":fontawesome-brands-docker: Docker run"

    ```bash
    docker pull akaax/synthetix:latest

    docker run -d \
      --name synthetix \
      -p 5000:5000 \
      -v synthetix-data:/app/data \
      -e QA_GRAPH_HOST=0.0.0.0 \
      -e QA_GRAPH_DEBUG=false \
      akaax/synthetix:latest
    ```

    Open **[http://localhost:5000](http://localhost:5000)**.

=== ":fontawesome-brands-docker: Docker Compose"

    ```bash
    docker compose up -d
    ```

    Full image docs, volumes, and env vars:
    [DOCKERHUB.md](https://github.com/Ashraf-Khabar/Synthetix/blob/main/DOCKERHUB.md)

!!! info ":fontawesome-brands-docker: Image details"
    Base `python:3.11-slim` · Gunicorn on port **5000** · data volume at `/app/data` · SQLite `data_game.db`

## Environment variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `QA_GRAPH_HOST` | `127.0.0.1` | Bind address (`0.0.0.0` in Docker) |
| `QA_GRAPH_PORT` | `5000` | HTTP port |
| `QA_GRAPH_DEBUG` | `true` | Flask debug (use `false` in production) |
| `QA_GRAPH_DB` | `data/data_game.db` | Pin SQLite path (disables multi-profile UI) |
| `QA_GRAPH_DATA_DIR` | — | Pin data directory |
| `QA_GRAPH_PROFILE` | `default` | Default workspace profile name |

## First workflow (5 minutes)

1. :material-folder-plus: **New test scope** — name your suite
2. :material-puzzle: **Module** — add functional areas on the overview
3. :material-link-variant: Drag **+** handles to connect modules
4. :material-cursor-default-click: **Double-click** a module — add steps
5. :material-form-textbox: Select a step — fill the **test data sheet**
6. :material-content-save: **Save** (or wait for auto-save)
7. :material-cog: Open **Settings** for theme, editor prefs, and defaults

## Keyboard shortcuts

| Action | Shortcut |
|--------|----------|
| Save | `Ctrl+S` |
| Search in scope | `Ctrl+F` |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Y` |
| Delete selection | `Delete` |
| Multi-select | `Ctrl+Click` |
| Cancel / close | `Escape` |

## Documentation site (this site)

```bash
pip install -r requirements.txt
pip install -r requirements-docs.txt
python -m mkdocs serve          # local preview
python -m mkdocs build --strict # static site in site/
```

Published automatically to GitHub Pages on pushes to `main` (see `.github/workflows/docs.yml`).
