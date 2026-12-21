# RefundPro

**Tax Refund Management & Financial Tracking System.** RefundPro manages tax refund cases from onboarding to final payment. It covers the 17-stage refund workflow, a double-entry bank ledger, allocation of refunds among clients and service providers, maker-checker payment approvals, a secure document store, team communication and 20 report templates. Permissions are enforced in the database itself.

- Currency **₦ (NGN)**, stored as integer **kobo**: no floating point anywhere money is calculated.
- Timezone **Africa/Lagos**, dates shown as **DD/MM/YYYY**.
- Stack: Next.js 15 (App Router, server actions), TypeScript, Tailwind CSS, Recharts, Supabase (PostgreSQL, Auth with TOTP two-factor, private Storage, Realtime).

| Guide | For |
|---|---|
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Installing, configuring Supabase and Vercel, activating the Super Admin |
| [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) | Super Admin and administrators: users, roles, permissions, financial rules, approvals |
| [docs/USER_GUIDE.md](docs/USER_GUIDE.md) | Staff and clients: day-to-day use of every module |
| [docs/BACKUP_RECOVERY.md](docs/BACKUP_RECOVERY.md) | Backups, restore drills, disaster recovery |
| [docs/SECURITY.md](docs/SECURITY.md) | Security model and pre-production review checklist |

## Modules

Dashboard (executive, operations, staff), Companies, Refund Applications, Process Tracker (Kanban, table and timeline views), Financial Overview (the consolidated refund schedule), Internal Finance (confidential), Allocation Calculator, Facilitators, Auditors & service providers, Bank & Cashbook, Payment Requests, Beneficiaries, Documents, Team Chat, House Updates, Tasks & Reminders, Calendar, Reports, Audit Logs, User Management and Settings / Control Centre. A separate **client portal** (`/client`) shows external users only what they have been granted. Administrators can check it with **Preview as Client**.

The navigation shows only the modules the signed-in user may open. Every page, server action, API route and file download is checked again on the server, and every table is protected by PostgreSQL Row-Level Security.

## Quick start (local)

Requirements: Node.js 20.6+ (22 recommended), the [Supabase CLI](https://supabase.com/docs/guides/cli) and Docker.

```bash
npm install
supabase start                     # local Postgres, Auth, Storage, mail catcher
supabase db reset                  # applies supabase/migrations/*
cp .env.example .env.local         # fill in the values printed by `supabase start`
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # -> BANK_DATA_ENCRYPTION_KEY
npm run bootstrap:superadmin       # invitation for SUPER_ADMIN_EMAIL; open it at http://localhost:54324
npm run dev                        # http://localhost:3000
```

Production setup is described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js development server, production build, production server |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (Vitest): money, allocation engine, dates, encryption, statement import, reports |
| `npm run test:db` | Builds a fresh PostgreSQL database from the migrations and runs the SQL test suite (permissions, RLS, ledger, payments, reversals, audit chain…) |
| `bash supabase/tests/demo_roundtrip.sh` | Loads the demo data set, checks the ledger and dashboard, clears it, checks the audit chain |
| `npm run bootstrap:superadmin` | Secure first activation of the Super Admin (see below) |
| `npm run demo:seed` / `demo:clear` | Load or clear fictional demo data, only in a project marked as a demo |
| `npm run backup` | Encrypted backup of the database and stored documents |
| `bash scripts/restore.sh <file>` | Verify or restore a backup |

`test:db` needs a local PostgreSQL 15+ server and a superuser (`PGUSER`, default `postgres`). It does not need Supabase: `supabase/tests/00_local_supabase_stub.sql` provides the parts of the `auth` and `storage` schemas the migrations use.

## Super Admin activation

The Super Admin address is **mustyjabo@gmail.com**. It is stored in `system_settings.super_admin_email` and cannot be changed from the application.

1. `npm run bootstrap:superadmin` sends an invitation to that address. The script refuses to run if any Super Admin is already active.
2. The link in the e-mail proves ownership of the mailbox. The user then chooses a password (12+ characters, mixed case, a digit and a symbol).
3. Enrolling an authenticator app (TOTP) is **mandatory** before the account can do anything.

A database trigger gives the Super Admin role only to that address, and only while no Super Admin exists. Nobody can promote themselves later. Everyone else joins by invitation from **User Management**, and public sign-up is disabled.

## Project layout

```
app/(app)/…            authenticated staff application (one folder per module)
app/client/            client / third-party portal
app/api/               file downloads, share links, report exports, scheduled jobs
app/auth/, app/login/  sign-in, invitation / reset callback, password setup, two-factor
components/            UI kit, layout (sidebar, top bar, privacy mode), forms, charts
lib/                   money (kobo), allocation engine, dates, encryption, auth/session,
                       storage, statement import, reports (builders + PDF/XLSX/CSV renderers)
supabase/migrations/   schema, RLS policies, ledger and workflow functions, audit trail
supabase/tests/        SQL test suite + demo round-trip
supabase/seed/demo.sql fictional demonstration data (demo projects only)
supabase/templates/    Auth e-mail templates
scripts/               bootstrap, demo, backup / restore
docs/                  guides
```

## Financial integrity, in brief

- **One ledger.** Every bank movement is posted through `post_transaction()`, which writes balanced double-entry lines. Posted transactions cannot be edited or deleted; database triggers block it. Corrections go through an approved **reversal** plus a replacement entry, and the original remains visible. Internal transfers between registered accounts are neither income nor expense.
- **Allocations** are calculated in the database from the basis selected for each line (available credit, applied, approved, received, service fee, fixed or a custom basis). Overrides need a reason and a supporting document. Alerts flag over-allocation, unallocated funds, received-vs-approved differences, duplicate payments and manual differences. **Unallocated money is never treated as profit.**
- **Payments** follow a maker-checker flow with configurable approval limits and levels. Nobody can approve their own request where independent approval is required. Payments to government or regulatory beneficiaries require a lawful basis, an official invoice or assessment, and an official payment channel. Unsupported payments are flagged for compliance review.
- **Audit trail.** Every change to a financial or access record, every login, download, export, approval and reversal is written to a hash-chained, append-only log. The tamper check at the top of **Audit Logs** recomputes the chain on every visit.

## Demo environment

Demo data belongs in a **separate Supabase project**, never in production. Once that project is migrated:

```bash
node --env-file=.env.local scripts/demo.mjs mark-demo   # only allowed on an empty database
npm run demo:seed
npm run demo:clear                                       # or Settings → Backup & demo
```

The application shows a yellow **DEMO ENVIRONMENT** banner. Clearing removes companies, cases, transactions and documents. It keeps users, settings and the audit trail, and it refuses to run anywhere not marked as a demo.
