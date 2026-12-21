#!/usr/bin/env bash
# Applies all migrations to a fresh local PostgreSQL database and runs the
# SQL test-suite. Usage: supabase/tests/run.sh [db_name]
set -euo pipefail
DB=${1:-refundpro_test}
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGUSER=${PGUSER:-postgres}
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
$PSQL -d "$DB" -f "$DIR/tests/00_local_supabase_stub.sql"
for f in "$DIR"/migrations/*.sql; do
  echo "migrate: $(basename "$f")"
  $PSQL -d "$DB" -f "$f"
done
for f in "$DIR"/tests/[1-9]*.sql; do
  echo "test:    $(basename "$f")"
  $PSQL -d "$DB" -o /dev/null -f "$f"
done
echo "ALL DATABASE TESTS PASSED"
