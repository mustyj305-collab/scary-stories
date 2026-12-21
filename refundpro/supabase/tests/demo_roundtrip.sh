#!/usr/bin/env bash
# Seeds the demo data set into a fresh database, checks the ledger and the
# dashboard, then clears it and checks that the audit chain is still intact.
# Usage: supabase/tests/demo_roundtrip.sh [db_name]
set -euo pipefail
DB=${1:-refundpro_demo_test}
DIR="$(cd "$(dirname "$0")/.." && pwd)"
export PGUSER=${PGUSER:-postgres}
PSQL="psql -v ON_ERROR_STOP=1 -q -X -At -d $DB"
CLAIMS="select set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-0000000000aa\",\"aal\":\"aal2\",\"role\":\"authenticated\"}', false);"
fail() { echo "FAIL: $*" >&2; exit 1; }

dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
$PSQL -f "$DIR/tests/00_local_supabase_stub.sql" >/dev/null
for f in "$DIR"/migrations/*.sql; do $PSQL -f "$f" >/dev/null; done
$PSQL -c "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000aa','mustyjabo@gmail.com'); update auth.users set email_confirmed_at = now();" >/dev/null

if $PSQL -f "$DIR/seed/demo.sql" >/dev/null 2>&1; then fail "seed ran outside a demo environment"; fi
echo "ok: seed refuses outside a demo environment"

$PSQL -c "update public.system_settings set value = '\"demo\"' where key = 'environment';" >/dev/null
$PSQL -f "$DIR/seed/demo.sql" >/dev/null
[ "$($PSQL -c 'select count(*) from companies')" -gt 0 ] || fail "no companies seeded"
[ "$($PSQL -c 'select count(*) from (select transaction_id from ledger_entries group by transaction_id having sum(debit_kobo) <> sum(credit_kobo)) x')" = 0 ] || fail "unbalanced ledger"
echo "ok: demo data seeded, ledger balanced"

out=$($PSQL -c "$CLAIMS select (public.dashboard_summary('{}')->>'companies')::int > 0" | tail -1)
[ "$out" = t ] || fail "dashboard summary empty"

$PSQL -c "$CLAIMS select public.admin_clear_demo_data();" >/dev/null
[ "$($PSQL -c 'select count(*) from companies')" = 0 ] || fail "companies left after clear"
[ "$($PSQL -c 'select count(*) from transactions')" = 0 ] || fail "transactions left after clear"
[ "$($PSQL -c "$CLAIMS select public.verify_audit_chain() is null" | tail -1)" = t ] || fail "audit chain broken"
echo "ok: demo data cleared, audit chain intact"
dropdb "$DB"
echo "DEMO ROUND TRIP PASSED"
