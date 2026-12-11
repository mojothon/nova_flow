<div align="center">

![Nova Flow banner](docs/images/banner.png)

</div>

# Nova Flow

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.2.0-blueviolet)](CHANGELOG.md)
[![Tests](https://img.shields.io/badge/tests-10%2F10-brightgreen)](tests/test_flow.mojo)
[![Built with Nova 5.0.2](https://img.shields.io/badge/Built%20with-Nova%205.0.2-orange)](https://github.com/mojothon/nova)
[![Mojo 1.2.x](https://img.shields.io/badge/Mojo-1.2.x-blue)](https://www.modular.com/mojo)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-13%2B-336791)](https://www.postgresql.org/)

AI-native workflow management system. Build and run DAG workflows whose nodes
can call LLMs, HTTP services, and transforms — managed from a modern Next.js
console.

- **Backend**: [Nova](https://github.com/mojothon/nova) 5.0.2 (Mojo 1.2) on port **8092**
- **Frontend**: Next.js 15 + React 19 + Tailwind CSS on port **3000**
- **Database**: PostgreSQL (`workflows` / `workflow_runs` / `run_steps` / `llm_providers`)

> Version `0.2.0` targets **Nova `>=5.0.2,<6`** and **Mojo `1.2.x`**, the
> same stack as `nova_chat` / `nova_starter` / `nova-demo`. See
> [docs/version.md](docs/version.md) for the full compatibility table.

## Screenshots

### Dashboard

Run funnel, 7-day volume, node-type distribution, and the most active workflows.

![Nova Flow dashboard](docs/images/dashboard.png)

### Workflow editor and live execution

Edit the DAG, inspect the JSON definition, and run it synchronously or over SSE
without leaving the page.

![Nova Flow workflow editor](docs/images/workflow-editor.png)

### Run history

Every run is persisted with status, trigger, input, and timestamps; click through
for the per-step trace.

![Nova Flow run history](docs/images/run-history.png)

## Features

- **DAG engine** with topological execution and cycle detection.
- **Four node types**: `transform` (template substitution), `http`, `condition`,
  and `llm`.
- **Edge gating**: a downstream node only runs when the source condition matches.
- **Templating**: `{{input.x}}` and `{{node_id.output}}` with JSON-aware
  substitution.
- **Sync + streaming execution**: `POST /run` returns the full run; `POST
  /run/stream` emits `run_started` / `step_start` / `step_done` /
  `run_finished` SSE events.
- **Provider registry**: OpenAI-compatible endpoints, optional default provider,
  and `NOVA_FLOW_ECHO=1` for offline development.
- **Dashboard stats**: run funnel, success rate, 7-day volume, node-type
  distribution, top workflows.
- **API docs**: OpenAPI 3.0 at `/openapi.json` and Swagger UI at `/docs`.

## Architecture

```
┌──────────────────────┐        HTTP / SSE        ┌──────────────────────┐
│  Next.js console     │ ───────────────────────▶ │  Nova (Mojo) :8092   │
│  React 19 :3000      │ ◀─────────────────────── │  DAG engine + API    │
└──────────────────────┘                          └──────────┬───────────┘
                                                             │
                                      ┌──────────────────────┼──────────────────────┐
                                      ▼                      ▼                      ▼
                               PostgreSQL            OpenAI-compatible          HTTP services
                            workflows/runs/steps          LLM endpoint          (node type http)
```

## Requirements

| Dependency | Version | Purpose |
| --- | --- | --- |
| [Mojo](https://www.modular.com/mojo) | `>=1.2.0,<1.3` | Compiler / runtime |
| [pixi](https://pixi.sh) | any recent | Environment and task runner |
| Nova | `>=5.0.2,<6` | Web framework, LLM client, SSE |
| flare | `>=0.4.2,<0.5` | HTTP runtime used by Nova 5.0.2 |
| json / max | `>=0.2.1` / `>=26.5.0` | Nova 5.0.2 host/run dependencies |
| Python | `>=3.14.11,<3.15` | Linked via `libpython3.14` |
| PostgreSQL | 13+ | Workflow, run, step, provider storage |

## Quick start

### 1. Install dependencies

```bash
pixi install
```

### 2. Create the database

```bash
bash scripts/setup_db.sh
```

The script is idempotent and uses the local PostgreSQL peer-auth socket on
`5432`. It creates the `nova_flow` role (password `nova_flow_dev`) and
database; if the role already exists, it resets that password. For a cluster on
another port or an admin account other than your OS user, pass the libpq
variables:

```bash
PGPORT=5433 PGUSER=postgres PGPASSWORD='...' bash scripts/setup_db.sh
```

If your PostgreSQL already has a different role/password, skip the script and
point the backend at your own database:

```bash
export NOVA_FLOW_DB_URL='postgresql://user:password@127.0.0.1:5433/nova_flow'
```

### 3. Start the backend

```bash
NOVA_FLOW_ECHO=1 pixi run server
# → http://127.0.0.1:8092   (health: /health, docs: /docs)
```

Nova 5.x's server core calls the CPython C-API directly. `mojo run main.mojo`
cannot resolve `PyGILState_*`, so `pixi run server` first runs
`scripts/build.sh`, which precompiles `src/nova_flow` and links
`libpython3.14` into `nova_flow_bin`. To build without starting:

```bash
pixi run bin
./nova_flow_bin
```

`NOVA_FLOW_ECHO=1` makes `llm` nodes answer locally — useful for tests, demos,
and UI work without an API key.

### 4. Start the frontend

```bash
cd frontend
npm install
npm run dev
# → http://localhost:3000
```

The frontend reads `NEXT_PUBLIC_API_BASE` (default `http://localhost:8092`);
copy `frontend/.env.example` to `frontend/.env.local` to override it.

## Workflow graph format

A workflow stores a JSONB graph:

```json
{
  "nodes": [
    {"id": "n1", "name": "greet", "type": "transform",
     "config": {"template": "Hello {{input.name}}!"}},
    {"id": "n2", "name": "check", "type": "condition",
     "config": {"expr": "{{input.flag}} equals yes"}},
    {"id": "n3", "name": "reply", "type": "llm",
     "config": {"prompt": "Compose a reply using: {{n1.text}}", "model": ""}}
  ],
  "edges": [
    {"from": "n1", "to": "n2"},
    {"from": "n2", "to": "n3", "condition": "true"}
  ]
}
```

| Node type | Config | Output |
| --- | --- | --- |
| `transform` | `template` — supports `{{input.x}}` / `{{node_id.output}}`; optional `mode: "json"` | `{"text": ...}` (or `{"value": ...}`) |
| `condition` | `expr` — `true` / `false`, bare `{{...}}`, or comparisons with `equals / ne / contains / gt / gte / lt / lte / startswith / endswith` | `{"result": true\|false, "expr": ...}` |
| `http` | `method` + `url` (+ templated `body` / `headers` / `timeout_ms`) | `{"status": ..., "text": ..., "json": ...}` |
| `llm` | `prompt` + optional `model` / `provider_id` / `system` / `temperature` / `max_tokens` | `{"text": ..., "model": ...}` |

An edge with `"condition": "true"` (or `"false"`) only passes when the source
condition node produced that result. Edges without a condition pass when the
source step succeeded.

## API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Liveness + database readiness |
| GET/POST | `/api/workflows` | List / create workflows |
| GET/PUT/DELETE | `/api/workflows/{id}` | Workflow CRUD |
| POST | `/api/workflows/{id}/toggle` | Enable / disable |
| POST | `/api/workflows/{id}/run` | Synchronous run (`{"input": {...}}`) |
| POST | `/api/workflows/{id}/run/stream` | SSE streaming run |
| GET | `/api/runs` | Run history (filters: `status`, `workflow_id`) |
| GET | `/api/runs/{id}` | Run detail incl. steps |
| GET/POST | `/api/providers` | LLM provider list / create |
| PUT/DELETE | `/api/providers/{id}` | Provider update / delete |
| GET | `/api/stats` | Dashboard statistics |
| GET | `/openapi.json`, `/docs` | OpenAPI spec + Swagger UI |

Example:

```bash
curl -s http://127.0.0.1:8092/api/workflows/1/run \
  -H 'Content-Type: application/json' \
  -d '{"input":{"name":"Nova","flag":"yes"}}'
```

## Environment

| Variable | Default | Description |
| --- | --- | --- |
| `NOVA_FLOW_DB_URL` | `postgresql://nova_flow:nova_flow_dev@127.0.0.1:5432/nova_flow` | PostgreSQL URL or libpq conninfo |
| `NOVA_FLOW_ECHO` | unset | `1` makes `llm` nodes echo their prompt |
| `OPENAI_API_KEY` | unset | Fallback key for the default provider |
| `NEXT_PUBLIC_API_BASE` | `http://localhost:8092` | Frontend → backend base URL |

## Tests and smoke

```bash
pixi run test                    # 10 PostgreSQL integration checks (echo mode)
pixi run bin && pixi run smoke   # HTTP smoke: CRUD, run, SSE, stats, docs
```

`scripts/test.sh` preflights PostgreSQL and deletes stale `/tmp` binaries before
compiling, so a build failure cannot masquerade as a previous pass.
`scripts/smoke.sh` starts the built binary, creates a workflow, runs it both
synchronously and over SSE, checks the OpenAPI/Swagger endpoints, then deletes
the workflow.

## Packaging and publishing

```bash
pixi run build      # rattler-build package from src/recipe.yaml
pixi run publish    # upload to prefix.dev mojo-force (PREFIX_API_KEY)
```

The package pins live in **two places**: `pixi.toml` for development and
`src/recipe.yaml` for consumers (`requirements.host` + `requirements.run`).
Change them together. The recipe's `package_contents` test gates
`lib/mojo/nova_flow.mojoc`, so an empty or failed precompile cannot be
published.

Install a published build with the real channel URL (not the web page URL):

```bash
pixi add nova_flow -c https://prefix.dev/mojo-force
```

## Project layout

```text
nova_flow/
├── main.mojo                  # entry point: build_app() + run on :8092
├── pixi.toml                  # dependencies + test/bin/server/smoke/build tasks
├── src/nova_flow/
│   ├── app.mojo               # CORS, routes, OpenAPI assembly
│   ├── db.mojo                # psycopg2 connection, schema, JSON helpers
│   ├── engine.mojo            # DAG engine: topo sort, nodes, SSE events
│   ├── handlers_workflows.mojo
│   ├── handlers_runs.mojo     # sync run + SSE streaming run
│   ├── handlers_providers.mojo
│   ├── handlers_stats.mojo
│   ├── handlers_common.mojo
│   └── version.mojo           # comptime __version__ = "0.2.0"
├── src/recipe.yaml            # conda package manifest
├── scripts/
│   ├── setup_db.sh            # idempotent role/database bootstrap
│   ├── build.sh               # precompile + link libpython3.14
│   ├── test.sh                # PostgreSQL integration suite
│   ├── smoke.sh               # HTTP smoke test
│   └── publish.sh             # upload to prefix.dev mojo-force
├── tests/test_flow.mojo       # engine + PostgreSQL integration test
├── docs/                      # MkDocs pages + banner
├── frontend/                  # Next.js 15 console
├── CHANGELOG.md
└── LICENSE
```

## Release scope

The repository intentionally excludes local state and generated files:

- `.pixi/`, `output/`, `*.mojoc`, `nova_flow_bin`
- `frontend/node_modules/`, `frontend/.next/`, `frontend/tsconfig.tsbuildinfo`
- `frontend/.env.local`, `.env*`
- PostgreSQL data / `*.db*`, logs, `.codebuddy/`
- real API keys or provider secrets

## Why Nova

Nova Flow shows a full-stack Mojo application using Nova's middleware chain,
CORS, SSE, OpenAPI generation, and HTTP server core — while the workflow model,
provider registry, and product UI stay in application code. If this helps you
evaluate Mojo web services, please star [Nova](https://github.com/mojothon/nova).

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md)
before changing behavior; run `pixi run test` and `pixi run smoke` before
opening a PR.

## License

MIT — see [LICENSE](LICENSE).
