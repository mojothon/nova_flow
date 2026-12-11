#!/usr/bin/env bash
# End-to-end HTTP smoke test for the built Nova Flow backend (echo mode).
# Run after `pixi run bin`; needs PostgreSQL but no LLM endpoint or API key.
set -euo pipefail
cd "$(dirname "$0")/.."

BIN=./nova_flow_bin
BASE=http://127.0.0.1:8092
ENV=.pixi/envs/default

# Use the project's Python (psycopg2 + json) even when run outside pixi.
export PATH="$(pwd)/$ENV/bin:$PATH"

if [ ! -x "$BIN" ]; then
  echo "$BIN not found — run 'pixi run bin' first" >&2
  exit 1
fi
if curl -sS -m 1 "$BASE/health" >/dev/null 2>&1; then
  echo "port 8092 is already serving; stop that server before smoke testing" >&2
  exit 1
fi

python - <<'PY'
import os
import psycopg2

url = os.environ.get(
    "NOVA_FLOW_DB_URL",
    "postgresql://nova_flow:nova_flow_dev@127.0.0.1:5432/nova_flow",
)
try:
    psycopg2.connect(url).close()
except Exception as exc:
    raise SystemExit(
        f"PostgreSQL is not reachable at {url}\n"
        "Run scripts/setup_db.sh (and start PostgreSQL) first, or set "
        "NOVA_FLOW_DB_URL.\n"
        f"driver error: {exc}"
    )
PY

LOG=/tmp/nova_flow_smoke.log
export LD_LIBRARY_PATH="$(pwd)/$ENV/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export MODULAR_HOME="$(pwd)/$ENV/share/max"

ok() { echo "  PASS $1"; }
fail() { echo "  FAIL $1">&2; tail -40 "$LOG">&2; exit 1; }

NOVA_FLOW_ECHO=1 "$BIN" >"$LOG" 2>&1 &
PID=$!
cleanup() {
  kill "$PID" 2>/dev/null || true
  wait "$PID" 2>/dev/null || true
}
trap cleanup EXIT

for _ in $(seq 1 60); do
  if curl -sS -m 1 "$BASE/health" >/dev/null 2>&1; then break; fi
  if ! kill -0 "$PID" 2>/dev/null; then fail "server exited during startup"; fi
  sleep 0.25
done
curl -sS -m 2 "$BASE/health" >/dev/null 2>&1 || fail "server did not start"

body=$(curl -sS -m 3 "$BASE/health")
[[ "$body" == *'"status": "ok"'* && "$body" == *'"database": "ok"'* ]] \
  && ok "GET /health (database ready)" || fail "GET /health: $body"

workflow='{
  "name": "smoke flow",
  "description": "HTTP smoke test",
  "graph": {
    "nodes": [
      {"id": "n1", "name": "greet", "type": "transform",
       "config": {"template": "Hello {{input.name}}!"}},
      {"id": "n2", "name": "reply", "type": "llm",
       "config": {"prompt": "Echo {{n1.text}}", "model": ""}}
    ],
    "edges": [{"from": "n1", "to": "n2"}]
  }
}'

body=$(curl -sS -m 5 -X POST "$BASE/api/workflows" \
  -H 'Content-Type: application/json' -d "$workflow")
[[ "$body" == *'"id"'* && "$body" == *'"graph": {'* ]] \
  && ok "POST /api/workflows (JSONB graph)" || fail "POST /api/workflows: $body"
wf_id=$(printf '%s' "$body" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')

body=$(curl -sS -m 3 "$BASE/api/workflows/$wf_id")
[[ "$body" == *'"name": "smoke flow"'* ]] \
  && ok "GET /api/workflows/{id}" || fail "GET /api/workflows/{id}: $body"

body=$(curl -sS -m 10 -X POST "$BASE/api/workflows/$wf_id/run" \
  -H 'Content-Type: application/json' \
  -d '{"input":{"name":"Nova"}}')
[[ "$body" == *'"status": "success"'* && "$body" == *'"steps"'* ]] \
  && ok "POST /api/workflows/{id}/run" || fail "run: $body"

body=$(curl -sS -m 10 -N -X POST "$BASE/api/workflows/$wf_id/run/stream" \
  -H 'Content-Type: application/json' \
  -d '{"input":{"name":"Nova"}}')
frames=$(printf '%s' "$body" | grep -o 'data:' | wc -l)
[[ "$frames" -ge 4 && "$body" == *"run_finished"* ]] \
  && ok "POST /api/workflows/{id}/run/stream (SSE, $frames frames)" \
  || fail "stream: $body"

body=$(curl -sS -m 3 "$BASE/api/stats")
[[ "$body" == *'"success_rate"'* && "$body" == *'"top_workflows"'* ]] \
  && ok "GET /api/stats" || fail "GET /api/stats: $body"

body=$(curl -sS -m 3 "$BASE/openapi.json")
[[ "$body" == *'"/api/workflows/{id}/run"'* ]] \
  && ok "GET /openapi.json" || fail "GET /openapi.json: $body"

body=$(curl -sS -m 3 "$BASE/docs")
[[ "$body" == *"swagger-ui"* ]] \
  && ok "GET /docs" || fail "GET /docs: $body"

curl -sS -m 3 -X DELETE "$BASE/api/workflows/$wf_id" >/dev/null
ok "DELETE /api/workflows/{id}"

echo
echo "SMOKE PASS"
