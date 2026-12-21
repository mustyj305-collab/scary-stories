#!/usr/bin/env bash
# Restores a backup made by scripts/backup.sh.
#
#   bash scripts/restore.sh backups/refundpro-YYYYmmdd-HHMMSS.tar.gz.enc [--verify-only]
#
# --verify-only decrypts, checks every checksum and lists the dump contents
# without touching any database (use it for monthly restore drills).
#
# A full restore targets a NEW Supabase project on which the migrations have
# already been applied (supabase db push). Seed rows created by the migrations
# are replaced by the backup's rows. See docs/BACKUP_RECOVERY.md. It never
# runs against a database that already holds companies unless
# RESTORE_FORCE=yes is set.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f .env.local ]; then set -a; . ./.env.local; set +a; fi

FILE=${1:?usage: restore.sh <backup.tar.gz.enc> [--verify-only]}
MODE=${2:-}
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE must be set}"

if [ -f "$FILE.sha256" ]; then sha256sum -c "$FILE.sha256"; fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
umask 077
if ! openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$FILE" -out "$WORK/archive.tar.gz" 2>/dev/null \
   || ! tar -C "$WORK" -xzf "$WORK/archive.tar.gz" 2>/dev/null; then
  echo "✖ Could not decrypt the backup: wrong BACKUP_PASSPHRASE or a damaged file." >&2; exit 1
fi
rm -f "$WORK/archive.tar.gz"
D=$(find "$WORK" -mindepth 1 -maxdepth 1 -type d | head -1)

echo "• verifying checksums"
(cd "$D" && sed -n '/^sha256:/,$p' MANIFEST.txt | tail -n +2 | sha256sum -c --quiet)
pg_restore --list "$D/database.dump" >/dev/null
pg_restore --list "$D/auth-storage.dump" >/dev/null
echo "✔ archive intact: $(grep '^created' "$D/MANIFEST.txt")"

if [ "$MODE" = "--verify-only" ]; then
  echo "  $(find "$D/storage" -type f | wc -l) storage object(s); database dump readable."
  exit 0
fi

: "${DATABASE_URL:?DATABASE_URL must be set}"
if [ "$(psql "$DATABASE_URL" -At -X -c "select to_regclass('public.companies') is not null")" != "t" ]; then
  echo "✖ The target database has no RefundPro schema. Apply the migrations first (supabase db push)." >&2
  exit 1
fi
existing=$(psql "$DATABASE_URL" -At -c "select count(*) from public.companies" 2>/dev/null || echo 0)
if [ "$existing" != "0" ] && [ "${RESTORE_FORCE:-}" != "yes" ]; then
  echo "✖ Target database already holds $existing companies. Restore into a new project," >&2
  echo "  or set RESTORE_FORCE=yes if you really intend to overwrite it." >&2
  exit 1
fi

echo "• restoring data (migrations must already be applied to this database)"
pg_restore --data-only --no-owner --no-privileges -f "$WORK/data.sql" "$D/database.dump"
pg_restore --data-only --no-owner --no-privileges -f "$WORK/auth.sql" "$D/auth-storage.dump"
# Triggers are paused for this session only (session_replication_role = replica) so
# the immutability and audit guards do not block re-loading the original history.
# Everything happens in one transaction: on any error nothing is changed.
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X <<SQL
begin;
set local session_replication_role = replica;
do \$\$ declare r record; begin
  for r in select format('%I.%I', schemaname, tablename) t from pg_tables where schemaname in ('public', 'private') loop
    execute 'truncate ' || r.t || ' cascade';
  end loop;
  truncate auth.users cascade;
  if to_regclass('storage.objects') is not null then truncate storage.objects, storage.buckets cascade; end if;
end \$\$;
\\i $WORK/data.sql
\\i $WORK/auth.sql
commit;
SQL

if [ -n "$(find "$D/storage" -type f -print -quit)" ]; then
  echo "• restoring storage objects"
  node scripts/storage-sync.mjs upload "$D/storage"
else
  echo "• no storage objects in this backup"
fi

echo "• checking audit chain"
psql "$DATABASE_URL" -At -X <<'SQL' || echo "  (open Audit Logs in the application and check the tamper check)"
select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'aal', 'aal2',
  'sub', (select p.id from public.profiles p join public.roles r on r.id = p.role_id
           where r.key = 'super_admin' and p.status = 'active' order by p.created_at limit 1))::text, false) \gset
select 'audit chain: ' || coalesce('BROKEN at entry ' || public.verify_audit_chain()::text, 'intact');
SQL
echo "✔ restore complete. Sign in and open Audit Logs: it must show "Tamper check passed"."
