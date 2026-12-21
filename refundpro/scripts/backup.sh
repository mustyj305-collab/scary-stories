#!/usr/bin/env bash
# Encrypted off-site backup of the RefundPro database and document storage.
#
#   npm run backup                  -> backups/refundpro-YYYYmmdd-HHMMSS.tar.gz.enc
#
# Requires: pg_dump (same major version as the server or newer), node, openssl.
# Environment (from .env.local or the shell):
#   DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
#   BACKUP_PASSPHRASE (>= 20 characters; store it in a password manager,
#   NOT next to the backups), BACKUP_DIR (optional, default ./backups),
#   BACKUP_SKIP_STORAGE=yes (database only)
#
# Restore with scripts/restore.sh. See docs/BACKUP_RECOVERY.md.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f .env.local ]; then set -a; . ./.env.local; set +a; fi

: "${DATABASE_URL:?DATABASE_URL must be set}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE must be set}"
[ "${#BACKUP_PASSPHRASE}" -ge 20 ] || { echo "BACKUP_PASSPHRASE must be at least 20 characters" >&2; exit 1; }
for t in pg_dump node openssl tar; do command -v "$t" >/dev/null || { echo "$t is required" >&2; exit 1; }; done

OUT_DIR=${BACKUP_DIR:-backups}
STAMP=$(TZ=Africa/Lagos date +%Y%m%d-%H%M%S)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
umask 077
mkdir -p "$OUT_DIR" "$WORK/refundpro-$STAMP"
D="$WORK/refundpro-$STAMP"

echo "• dumping application schemas (public, private)"
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=private --file="$D/database.dump"
echo "• dumping user accounts and storage metadata"
pg_dump "$DATABASE_URL" --format=custom --data-only --no-owner --no-privileges \
  --table=auth.users --table=auth.identities --table=auth.mfa_factors \
  --table=storage.buckets --table=storage.objects --file="$D/auth-storage.dump"

if [ "${BACKUP_SKIP_STORAGE:-}" = "yes" ]; then
  echo "• storage skipped (BACKUP_SKIP_STORAGE=yes)"; mkdir -p "$D/storage"
else
  echo "• copying storage objects"
  node scripts/storage-sync.mjs download "$D/storage"
fi

cat > "$D/MANIFEST.txt" <<EOF
RefundPro backup
created:   $(TZ=Africa/Lagos date '+%d/%m/%Y %H:%M:%S') (Africa/Lagos)
host:      $(hostname)
git:       $(git rev-parse --short HEAD 2>/dev/null || echo unknown)
database:  database.dump (public + private), auth-storage.dump (accounts, MFA factors, storage metadata)
storage:   storage/<bucket>/<path>
sha256:
$(cd "$D" && find . -type f ! -name MANIFEST.txt -print0 | sort -z | xargs -0 sha256sum)
EOF

FILE="$OUT_DIR/refundpro-$STAMP.tar.gz.enc"
tar -C "$WORK" -czf - "refundpro-$STAMP" \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -out "$FILE"
sha256sum "$FILE" > "$FILE.sha256"

echo "✔ backup written: $FILE ($(du -h "$FILE" | cut -f1))"
echo "  Copy it (and the .sha256 file) to off-site storage. Keep the passphrase separately."

# Optional retention: delete local backups older than BACKUP_RETENTION_DAYS
if [ -n "${BACKUP_RETENTION_DAYS:-}" ]; then
  find "$OUT_DIR" -name 'refundpro-*.tar.gz.enc*' -mtime +"$BACKUP_RETENTION_DAYS" -print -delete
fi
