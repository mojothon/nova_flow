# Nova Flow

![Nova Flow banner](images/banner.png)

AI-native, self-hosted workflow engine for DAGs that mix LLM calls, HTTP
requests, transforms, and conditional gates. A Mojo/Nova API, a Next.js console,
and PostgreSQL persistence keep the whole loop — define, run, inspect — in one
place.

`0.2.0` targets **Nova `>=5.0.2,<6`** and **Mojo `1.2.x`**, the same dependency
set as `nova_chat`, `nova_starter`, and `nova-demo`. See the
[version compatibility table](version.md) for the full pin set.

![Nova Flow dashboard](images/dashboard.png)

## What it provides

| Surface | Description |
| --- | --- |
| Workflows | CRUD, enable/disable, JSONB graph storage |
| Execution | Topological DAG run with cycle detection |
| Node types | `transform`, `condition`, `http`, `llm` |
| Streaming | `POST /api/workflows/{id}/run/stream` over SSE |
| Runs | History, per-step inputs/outputs/latency, status filters |
| Providers | OpenAI-compatible LLM provider registry + default fallback |
| Dashboard | Counters, success rate, 7-day volume, node-type distribution |
| Docs | OpenAPI 3.0 at `/openapi.json`, Swagger UI at `/docs` |

## Quick start

```bash
pixi install
bash scripts/setup_db.sh      # idempotent PostgreSQL role/database bootstrap
pixi run server               # builds nova_flow_bin, listens on :8092
```

```bash
cd frontend
npm ci
npm run dev                   # http://localhost:3000
```

Nova 5.x's server core calls the CPython C-API directly. `mojo run main.mojo`
cannot resolve `PyGILState_*`; `pixi run server` builds a binary linked against
`libpython3.14` first.

`NOVA_FLOW_ECHO=1` makes `llm` nodes answer locally, so the engine, tests, and
smoke run without an API key.

> The API has no built-in authentication and uses permissive CORS. Keep it
> behind an authenticated proxy outside local development; see the
> [Security section](https://github.com/mojothon/nova_flow#security).

## Workflow graph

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

- `transform` substitutes `{{input.x}}` / `{{node_id.output}}` into `template`.
- `condition` supports `true`/`false`, bare `{{...}}` truthiness, and
  `equals / ne / contains / gt / gte / lt / lte / startswith / endswith`.
- `http` calls an absolute URL with templated body/headers.
- `llm` uses the default provider (or `provider_id`) from `llm_providers`;
  `NOVA_FLOW_ECHO=1` keeps it offline.

## Tests

```bash
pixi run test                 # PostgreSQL integration suite (echo mode)
pixi run bin && pixi run smoke
```

The smoke script creates a workflow, runs it synchronously and over SSE,
checks stats/OpenAPI/Swagger, then deletes it. It needs PostgreSQL but no LLM.

Full installation, environment variables, API examples, and packaging notes
live in the project [README](https://github.com/mojothon/nova_flow); changes are
tracked in the
[CHANGELOG](https://github.com/mojothon/nova_flow/blob/main/CHANGELOG.md).
