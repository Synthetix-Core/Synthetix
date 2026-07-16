# Synthetix Platform — automated tests

Three test suites run in CI on every **pull request** and **push to `main`**, and before **version releases** (`v*` tags).

## Layout

```
tests/
  conftest.py          # shared pytest fixtures (temp DB, Flask client)
  api-tests/           # HTTP API integration tests (pytest)
  unit-tests/          # backend unit tests (pytest)
  e2e-tests/           # browser end-to-end tests (Playwright)
```

## Run locally

### Prerequisites

```bash
pip install -r requirements.txt -r requirements-dev.txt
```

### Unit tests

```bash
pytest tests/unit-tests -v
```

### API tests

```bash
pytest tests/api-tests -v
```

### All Python tests

```bash
pytest tests/unit-tests tests/api-tests -v
```

### E2E tests

```bash
cd tests/e2e-tests
npm install
npx playwright install chromium
npm test
```

Playwright starts the Flask app automatically (`python app.py`) with an isolated DB at `data/e2e-test.db`.

## CI/CD

Workflow: `.github/workflows/ci-tests.yml`

| Job | Command |
|-----|---------|
| `unit-tests` | `pytest tests/unit-tests` |
| `api-tests` | `pytest tests/api-tests` |
| `e2e-tests` | `npm test` in `tests/e2e-tests` |

Triggers:

- `pull_request` → `main`
- `push` → `main`
- `push` tag `v*`
- reusable via `workflow_call` (used by release workflow)

Legacy scripts in `scripts/verify_*.py` remain for manual smoke checks; CI uses `tests/` exclusively.
