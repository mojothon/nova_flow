#!/usr/bin/env bash
# Create the Nova Flow PostgreSQL role + database (idempotent).
#
# Defaults to the local peer-auth socket on 5432. Override for another cluster:
#
#   PGPORT=5433 PGUSER=postgres PGPASSWORD='...' bash scripts/setup_db.sh
#   PGHOST=127.0.0.1 PGPORT=5433 PGUSER=postgres PGPASSWORD='...' bash scripts/setup_db.sh
#
# PGUSER/PGPASSWORD are consumed by psql for the *admin* connection; the
# application role is always nova_flow/nova_flow_dev.
set -euo pipefail

ROLE="nova_flow"
PASS="nova_flow_dev"
DB="nova_flow"

PGHOST="${PGHOST:-/var/run/postgresql}"
PGPORT="${PGPORT:-5432}"
PSQL=(psql -h "$PGHOST" -p "$PGPORT" -d postgres)

if ! "${PSQL[@]}" -c 'SELECT 1' >/dev/null 2>&1; then
  cat >&2 <<EOF
Cannot connect to PostgreSQL at ${PGHOST}:${PGPORT} as ${PGUSER:-$(id -un)}.

Start the cluster first, or pass an admin account/port, for example:
  PGPORT=5433 PGUSER=postgres PGPASSWORD='...' bash scripts/setup_db.sh
EOF
  exit 1
fi

if "${PSQL[@]}" -tc "SELECT 1 FROM pg_roles WHERE rolname='${ROLE}'" | grep -q 1; then
  # Keep the project role's password deterministic even if it already exists
  # (a stale password is the usual reason a previous bootstrap failed).
  "${PSQL[@]}" -c "ALTER ROLE ${ROLE} WITH LOGIN PASSWORD '${PASS}';"
else
  "${PSQL[@]}" -c "CREATE ROLE ${ROLE} LOGIN PASSWORD '${PASS}';"
fi

"${PSQL[@]}" -tc "SELECT 1 FROM pg_database WHERE datname='${DB}'" | grep -q 1 || \
  "${PSQL[@]}" -c "CREATE DATABASE ${DB} OWNER ${ROLE};"

echo "OK: role ${ROLE} and database ${DB} ready."
echo "Test TCP connection:"

# A unix-socket PGHOST cannot be reused for the TCP check.
TEST_HOST="$PGHOST"
case "$TEST_HOST" in
  /*) TEST_HOST=127.0.0.1 ;;
esac
PGUSER="$ROLE" PGPASSWORD="$PASS" psql \
  -h "$TEST_HOST" -p "$PGPORT" -U "$ROLE" -d "$DB" -c "SELECT 1;" | head -4
