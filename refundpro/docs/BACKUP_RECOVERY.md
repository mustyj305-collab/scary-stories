# Backup and recovery

RefundPro's data lives in two places in Supabase:

- **PostgreSQL**: all records, the ledger, the audit trail, user profiles and accounts.
- **Storage**: uploaded documents, chat attachments and the logo.

Back up both. Keep two secrets **outside** the backups, in a password manager:

- `BANK_DATA_ENCRYPTION_KEY`: without it, the encrypted account numbers in a backup cannot be read.
- `BACKUP_PASSPHRASE`: without it, the backup files cannot be opened.

## Layers of protection

| Layer | What | How often | Kept |
|---|---|---|---|
| Supabase daily backups | Database | Daily (Pro plan and above) | 7–30 days, by plan |
| Supabase Point-in-Time Recovery | Database, to any second | Continuous (add-on) | 7–28 days |
| `npm run backup` | Database **and** storage, encrypted | Daily (schedule it) | Your choice. Keep at least 30 daily and 12 monthly copies, off-site |

Supabase's own backups do **not** include Storage objects, which is why the script copies them too.

## Running the encrypted backup

On a secure machine with `pg_dump` (PostgreSQL 15 or newer), Node.js 20.6+ and `openssl`:

```bash
# .env.local holds DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BACKUP_PASSPHRASE
npm run backup
```

This produces `backups/refundpro-YYYYmmdd-HHMMSS.tar.gz.enc` and a `.sha256` checksum file. The archive contains:

- `database.dump`: the `public` and `private` schemas (schema and data)
- `auth-storage.dump`: user accounts, two-factor factors and storage metadata
- `storage/`: every stored file
- `MANIFEST.txt`: the date, git version and a SHA-256 checksum of every file

The archive is encrypted with AES-256 using a key derived from `BACKUP_PASSPHRASE` (PBKDF2, 600,000 iterations).

Options:

- `BACKUP_DIR`: output folder.
- `BACKUP_RETENTION_DAYS`: delete local copies older than this many days.
- `BACKUP_SKIP_STORAGE=yes`: database only.

Schedule it, for example with cron on a small server:

```cron
30 1 * * * cd /opt/refundpro && npm run backup >> /var/log/refundpro-backup.log 2>&1 && aws s3 cp --recursive backups/ s3://your-offsite-bucket/refundpro/ --exclude "*" --include "refundpro-$(date +\%Y\%m\%d)*"
```

Copy every backup off-site, to a different provider or account than Supabase, and enable versioning or object lock there.

## Monthly restore drill

Check that a backup can be opened and is complete, without touching any database:

```bash
bash scripts/restore.sh backups/refundpro-20260301-013000.tar.gz.enc --verify-only
```

Every quarter, do a full restore into a **scratch** Supabase project (next section), sign in and check:

- the dashboard totals
- that a sample document opens
- that **Audit Logs** shows "Tamper check passed"

## Full recovery into a new project

Use this after losing the project, or to rebuild from a known-good point.

1. Create a new Supabase project and configure it as in [DEPLOYMENT.md](DEPLOYMENT.md) §1, steps 3–10.
2. Apply the migrations at the same version as the backup (`git checkout <git hash from MANIFEST.txt>`):
   ```bash
   supabase link --project-ref <new-ref> && supabase db push
   ```
3. Restore, with `.env.local` pointing at the **new** project:
   ```bash
   bash scripts/restore.sh backups/refundpro-YYYYmmdd-HHMMSS.tar.gz.enc
   ```
   The script:
   1. checks the checksums
   2. refuses to run if the target already holds companies (override with `RESTORE_FORCE=yes`)
   3. loads all data in **one transaction**, so on any error nothing is changed
   4. uploads the stored files
   5. verifies the audit chain

   Triggers are paused only for the restore session, so the original history, timestamps and hashes are loaded exactly as they were.
4. Set the application's environment variables to the new project. Use the **same** `BANK_DATA_ENCRYPTION_KEY`. Then redeploy.
5. Update the Supabase Site URL and redirect URL if the domain changed.
6. Sign in as the Super Admin. Existing passwords and two-factor apps keep working because accounts are restored. Open **Audit Logs** and confirm "Tamper check passed".
7. Users who were signed in must sign in again.

## Point-in-time recovery (accidental changes)

RefundPro never deletes posted financial data, and every change is in the audit trail, so most mistakes are fixed **inside** the application. Use reversals for transactions and corrections with a reason for other records.

For a database-level problem, use Supabase **Database → Backups → Point in time**. Restore to a **new** project when possible, so you can compare before switching over.

## What is not in the backups

- Environment variables and secrets: keep them in your password manager and your hosting provider.
- Supabase project settings (auth, SMTP, templates): they are documented in DEPLOYMENT.md, and the templates are in `supabase/templates/`.
- Application code: it is in git. Tag every production release.
