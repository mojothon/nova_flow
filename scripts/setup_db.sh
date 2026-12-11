#!/usr/bin/env bash
# Create the Nova Flow PostgreSQL role + database (idempotent).
# Uses the local peer-auth socket as the current OS user.
set -euo pipefail

ROLE="nova_flow"
PASS="nova_flow_dev"
DB="nova_flow"

PSQL="psql -h /var/run/postgresql"

$PSQL -tc "SELECT 1 FROM pg_roles WHERE rolname='${ROLE}'" | grep -q 1 || \
  $PSQL -c "CREATE ROLE ${ROLE} LOGIN PASSWORD '${PASS}';"

$PSQL -tc "SELECT 1 FROM pg_database WHERE datname='${DB}'" | grep -q 1 || \
  $PSQL -c "CREATE DATABASE ${DB} OWNER ${ROLE};"

echo "OK: role ${ROLE} and database ${DB} ready."
echo "Test TCP connection:"
PGPASSWORD=${PASS} psql -h 127.0.0.1 -U ${ROLE} -d ${DB} -c "SELECT 1;" | head -4
