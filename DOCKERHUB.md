# SYNTHETIX

**Map QA test data and flows as an interactive graph.**

SYNTHETIX is a local-first web application for QA teams. Model test scenarios as a visual graph instead of flat spreadsheets: each step is a node, each dependency is a link, and each step carries a structured test data sheet.

---

## Quick start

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

Open **http://localhost:5000**

---

## Docker Compose

```yaml
services:
  synthetix:
    image: akaax/synthetix:latest
    ports:
      - "5000:5000"
    volumes:
      - synthetix-data:/app/data
    environment:
      QA_GRAPH_HOST: "0.0.0.0"
      QA_GRAPH_DEBUG: "false"
      QA_GRAPH_PROFILE: "default"
    restart: unless-stopped

volumes:
  synthetix-data:
```

```bash
docker compose up -d
```

---

## What you get

| Feature | Description |
|---------|-------------|
| **Graph editor** | Two-level maps: product overview + per-module step flows |
| **Test data sheets** | Structured fields, tables, screenshots, run status |
| **Excel export/import** | Styled workbooks with round-trip fidelity |
| **Team bundles** | ZIP sync between QAs with diff review import |
| **Workspace profiles** | Isolated SQLite databases per QA or environment |
| **Backups** | Automatic SQLite backups on save |
| **Offline** | No CDN — runs fully local after pull |

---

## Image details

| | |
|---|---|
| **Base** | `python:3.11-slim` |
| **Server** | Gunicorn on port **5000** |
| **User** | Non-root `appuser` |
| **Data path** | `/app/data` (mount a volume here) |
| **Database** | SQLite (`data_game.db`) |

---

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `QA_GRAPH_HOST` | `127.0.0.1` | Bind address — use `0.0.0.0` in Docker |
| `QA_GRAPH_PORT` | `5000` | HTTP port |
| `QA_GRAPH_DEBUG` | `true` | Flask debug — set `false` in production |
| `QA_GRAPH_DATA_DIR` | `data/` | Data root (DB + attachments) |
| `QA_GRAPH_DB` | `data/data_game.db` | Pin SQLite path (disables profile UI) |
| `QA_GRAPH_PROFILE` | `default` | Default workspace profile |

---

## Persistence & backup

All test scopes live in SQLite under `/app/data`. **Always mount a volume:**

```bash
-v synthetix-data:/app/data
```

Backup the volume:

```bash
docker run --rm \
  -v synthetix-data:/data \
  -v $(pwd):/backup \
  alpine tar czf /backup/synthetix-backup.tar.gz -C /data .
```

Restore:

```bash
docker run --rm \
  -v synthetix-data:/data \
  -v $(pwd):/backup \
  alpine sh -c "cd /data && tar xzf /backup/synthetix-backup.tar.gz"
```

---

## Tags

| Tag | Source |
|-----|--------|
| `latest` | Default branch (main) |
| `v1.0.x` | Git release tags |

---

## Build from source

```bash
git clone https://github.com/Ashraf-Khabar/Synthetix.git
cd Synthetix
docker build -f dockerfile -t akaax/synthetix:latest .
docker push akaax/synthetix:latest
```

CI publishes automatically via GitHub Actions (`.github/workflows/docker.yml`) on push to main and on Git tags.

---

## Links

- **GitHub:** https://github.com/Ashraf-Khabar/Synthetix
- **Presentation site:** `presentation-site/index.html` in the repository
- **License:** MIT

---

## Support

Report issues on GitHub. For enterprise deployments with fixed data paths, set `QA_GRAPH_DATA_DIR` or `QA_GRAPH_DB` and mount your volume accordingly.
