#!/usr/bin/env bash
# Build and run the Nova Flow integration suite (echo mode).
#
# Requires a reachable PostgreSQL with the nova_flow role/database; run
# scripts/setup_db.sh once on a fresh machine.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV=.pixi/envs/default
if [ ! -x "$ENV/bin/mojo" ]; then
  echo "mojo not found under $ENV/bin — run 'pixi install' first" >&2
  exit 1
fi

export PATH="$(pwd)/$ENV/bin:$PATH"
export MODULAR_HOME="$(pwd)/$ENV/share/max"
export LD_LIBRARY_PATH="$(pwd)/$ENV/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export NOVA_FLOW_ECHO=1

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

rm -f nova_flow.mojoc
mojo precompile src/nova_flow -o nova_flow.mojoc

# Never let a stale /tmp binary turn a compile failure into a false pass.
rm -f /tmp/nova_flow_test
mojo build -I src tests/test_flow.mojo -o /tmp/nova_flow_test \
  -Xlinker -L"$(pwd)/$ENV/lib" -Xlinker -lpython3.14
/tmp/nova_flow_test
