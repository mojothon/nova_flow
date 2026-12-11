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
[![Next.js 15](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org/)

AI-native, self-hosted workflow engine for DAGs that mix LLM calls, HTTP
requests, transforms, and conditional gates. A Mojo/Nova API, a Next.js console,
and PostgreSQL persistence keep the whole loop — define, run, inspect — in one
place.

| Layer | Stack | Responsibility |
| --- | --- | --- |
| Engine & API | Mojo 1.2 + [Nova](https://github.com/mojothon/nova) 5.0.2 · `:8092` | DAG execution, REST/SSE, OpenAPI |
| Console | Next.js 15 + React 19 + Tailwind CSS · `:3000` | Workflow editor, run history, providers, dashboard |
| Storage | PostgreSQL 13+ | JSONB graphs, runs, step traces, provider registry |
| LLM access | OpenAI-compatible endpoints | Default provider, per-node override, offline echo mode |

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

## Use cases

- Triage and route inbound support tickets, then draft a reply for high-priority
  cases.
- Build content and RAG preparation pipelines that fetch, transform, summarize,
  and hand off documents to your indexer.
- Probe external APIs and turn failures into an alerting or reporting step.
- Automate internal back-office flows that need deterministic transforms around
  one or more LLM calls.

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
| OS | Linux x86_64 | Current `pixi.toml` platform |
| [Mojo](https://www.modular.com/mojo) | `>=1.2.0,<1.3` | Compiler / runtime |
| [pixi](https://pixi.sh) | any recent | Environment and task runner |
| Nova | `>=5.0.2,<6` | Web framework, LLM client, SSE |
| flare | `>=0.4.2,<0.5` | HTTP runtime used by Nova 5.0.2 |
| json / max | `>=0.2.1` / `>=26.5.0` | Nova 5.0.2 host/run dependencies |
| Python | `>=3.14.11,<3.15` | Linked via `libpython3.14` |
| Node.js | `>=18.18` | Next.js 15 console build |
| PostgreSQL | 13+ (tested on 17) | Workflow, run, step, provider storage |

The current pixi manifest targets `linux-64`; the backend build links against
`libpython3.14` from the pixi environment.

## Quick start

Prerequisites: a running PostgreSQL instance and Node.js 18.18+ for the console.
The backend listens on `8092`; the console defaults to `3000`.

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
export a connection URL before starting the backend:

```bash
export NOVA_FLOW_DB_URL='postgresql://user:password@127.0.0.1:5433/nova_flow'
```

If the bootstrap used a non-default port, export the matching URL in the same
shell; the backend does not inherit `PGPORT` automatically.

### 3. Start the backend

```bash
NOVA_FLOW_ECHO=1 pixi run server
# → http://127.0.0.1:8092   (health: /health, docs: /docs)
```

Verify it is up:

```bash
curl -s http://127.0.0.1:8092/health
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
npm ci
npm run dev
# → http://localhost:3000
```

`npm ci` installs exactly the versions in `package-lock.json`; use `npm install`
only when changing dependencies. The frontend reads `NEXT_PUBLIC_API_BASE`
(default `http://localhost:8092`); copy `frontend/.env.example` to
`frontend/.env.local` to override it.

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
| GET/POST | `/api/workflows` | List (`limit`, `offset`, `q`) / create workflows |
| GET/PUT/DELETE | `/api/workflows/{id}` | Workflow CRUD |
| POST | `/api/workflows/{id}/toggle` | Enable / disable |
| POST | `/api/workflows/{id}/run` | Synchronous run (`{"input": {...}}`) |
| POST | `/api/workflows/{id}/run/stream` | SSE streaming run |
| GET | `/api/runs` | Run history (`status`, `workflow_id`, `limit`, `offset`) |
| GET | `/api/runs/{id}` | Run detail incl. steps |
| GET/POST | `/api/providers` | LLM provider list / create |
| PUT/DELETE | `/api/providers/{id}` | Provider update / delete |
| GET | `/api/stats` | Dashboard statistics |
| GET | `/openapi.json`, `/docs` | OpenAPI spec + Swagger UI |

> The API is unauthenticated and CORS is permissive; see [Security](#security).

Example:

```bash
curl -s http://127.0.0.1:8092/api/workflows/1/run \
  -H 'Content-Type: application/json' \
  -d '{"input":{"name":"Nova","flag":"yes"}}'
```

Replace `1` with an id returned by `POST /api/workflows` or `GET /api/workflows`.

## Environment

| Variable | Default | Description |
| --- | --- | --- |
| `NOVA_FLOW_DB_URL` | `postgresql://nova_flow:nova_flow_dev@127.0.0.1:5432/nova_flow` | PostgreSQL URL or libpq conninfo |
| `NOVA_FLOW_ECHO` | unset | `1` makes `llm` nodes echo their prompt |
| `OPENAI_API_KEY` | unset | Fallback key for the default provider |
| `NEXT_PUBLIC_API_BASE` | `http://localhost:8092` | Frontend → backend base URL |

## Security

Nova Flow is intended as a self-hosted internal tool, not a hardened multi-tenant
service:

- The HTTP API has no built-in authentication or authorization. Do not expose
  `8092` or the console directly to the public internet; put them behind an
  authenticated reverse proxy and restrict network access.
- CORS is permissive so the local Next.js console can call the backend. Tighten
  it in `src/nova_flow/app.mojo` before deploying to a shared environment.
- `http` nodes can call arbitrary absolute URLs, including internal services.
  Restrict outbound network access in untrusted environments.
- Provider API keys can come from the provider record or its `env_var`; never
  commit keys. The default `nova_flow_dev` password is for local development
  only; use a different role/password via `NOVA_FLOW_DB_URL` outside your machine.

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

The `mojo-force` channel does not currently contain `nova_flow`; the recipe is
ready, but publishing requires `PREFIX_API_KEY` (`pixi run publish`). Until a
release is uploaded, run from source using the quick start above. Once
published, install with the channel URL (not the web page URL):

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
- `frontend/.env.local`, real `.env*` files, logs, `.codebuddy/`
- PostgreSQL data / `*.db*`
- real API keys or provider secrets

## Why Nova

Nova Flow shows a full-stack Mojo application using Nova's middleware chain,
CORS, SSE, OpenAPI generation, and HTTP server core — while the workflow model,
provider registry, and product UI stay in application code. If this helps you
evaluate Mojo web services, please star [Nova](https://github.com/mojothon/nova).

## Troubleshooting

- `password authentication failed for user "nova_flow"`: rerun the bootstrap
  with an admin account, e.g.
  `PGPORT=5433 PGUSER=postgres bash scripts/setup_db.sh`, or export a matching
  `NOVA_FLOW_DB_URL`.
- `port 8092 is already serving`: stop the old backend before running
  `pixi run smoke`; the smoke script refuses to share the port.
- `libpython3.14` / `PyGILState_*` errors: run `pixi install` and use
  `pixi run server` or `pixi run bin`, not `mojo run main.mojo`.
- Console shows "Failed to fetch": confirm the backend is on `8092` and set
  `NEXT_PUBLIC_API_BASE` to an origin the browser can reach.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md)
before changing behavior; run `pixi run test` and `pixi run smoke` before
opening a PR.

## License

MIT — see [LICENSE](LICENSE).
