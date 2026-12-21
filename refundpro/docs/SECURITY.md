# Security model

This document is for security reviewers and administrators. Report a vulnerability privately to the Super Admin; do not open a public issue.

## Principles

1. **The database is the last line of defence.** Every table has Row-Level Security. Every financial operation is a `SECURITY DEFINER` function that checks permissions itself. The web application's checks are a second layer, not the only one. A user calling the Supabase REST API directly with their own token gets exactly the same answers as the UI.
2. **No secrets in the browser.**
   - The browser holds only the public anon key and the user's own session.
   - The service-role key, bank-data encryption key, SMTP password and cron secret are server-only environment variables, in modules guarded by `server-only`.
   - The production build is checked for leaked variable names.
3. **Financial history is append-only.** Posted transactions, ledger entries and audit-log entries cannot be updated, deleted or truncated. Triggers enforce this. Corrections are reversals.
4. **Least privilege by default.** New accounts get the Read-Only role until an administrator assigns one. Public sign-up is disabled.

## Authentication

- Supabase Auth with e-mail and password. Accounts are created by invitation only, and the e-mail must be verified.
- Passwords are 12+ characters with mixed classes. They are checked by Supabase and by the application, and are never visible to administrators.
- **TOTP two-factor authentication.**
  - Mandatory for the Super Admin. It can be required per user.
  - Required for any confidential-finance access while the policy is on.
  - Enforced in SQL through the session's `aal` claim (`public.mfa_satisfied()`, `public.has_perm()`), so an aal1 token cannot read protected rows even through the API.
- Sessions:
  - Supabase JWTs with refresh-token rotation, and an application idle sign-out (default 30 minutes).
  - Administrators can revoke all of a user's sessions instantly.
  - Suspension bans the account in Auth and removes every permission in the database.
- Login history (IP address, user agent) is in the audit trail.
- **Super Admin bootstrap.** A trigger grants the Super Admin role only to the configured address, only while none exists. The address setting cannot be changed through the API.

## Authorisation

- Permissions come from the role, plus per-user grant or deny overrides (`public.has_perm`). Company scope comes from `company_assignments`, with per-company finance, document and download flags (`public.can_access_company`, `public.can_company_finance`).
- Confidential data covers internal facilitator allocations, internal beneficiaries, the profit view and confidential documents and transactions. It is filtered **in the database** by `is_confidential` columns and `view_confidential_finance`. The views used by external reports (`client_*` functions) never select these columns.
- Escalation guards:
  - Only the Super Admin can grant `view_confidential_finance`, assign the Super Admin role or change the two-factor policy.
  - Nobody can change their own role or their own permission overrides.
  - Nobody else can modify the Super Admin's account.
  - Clients can never have all-company access.
  - Settings keys `super_admin_email` and `environment` are read-only to the API.
- Segregation of duties:
  - Payment requesters cannot approve their own requests.
  - Each approval level needs a different approver.
  - The approver's role and personal limit must cover the amount (`public.decide_payment_request`).
- Compliance: payments to government or regulatory beneficiaries need an approved engagement with a recorded lawful basis, official invoice or assessment, verified beneficiary and official channel (`public.submit_payment_request`).

## Files

- The `documents` and `chat` buckets are **private**, with no storage policies for end users. Every download goes through `/api/documents/[id]/download` or `/api/chat/[messageId]`. These check the user's permission with the user's own session (`public.can_view_document`, which honours confidential, restricted and per-company download flags), record the access, and only then stream the file with the service role.
- Uploads are checked for allowed type and size (50 MB). File names are sanitised and stored under random keys.
- Share links are random 256-bit tokens, stored as SHA-256 hashes. They expire after at most 30 days, can be revoked, are rate-limited, and every use is logged.
- The `branding` bucket is public and holds only the logo.

## Data protection

- Bank account numbers are encrypted with **AES-256-GCM**, with a random IV per value and authenticated encryption (`lib/crypto.ts`). The key lives only in the server environment. Only the last four digits are stored in clear for display. Full numbers are decrypted on the server only for users with bank permissions.
- Money is stored as integer kobo (`bigint`), with check constraints. Percentages are `numeric(7,4)`. The TypeScript preview engine is verified against the SQL engine.
- E-mail notifications contain links only, never amounts or names of beneficiaries.

## Audit trail

`public.audit_logs` records actor, action, table, record, previous and new values, reason, IP address, user agent and session. Each row stores the SHA-256 hash of its content and of the previous row's hash. Update, delete and truncate are blocked by triggers. `public.verify_audit_chain()` recomputes the chain and returns the first broken entry. Rows are written by `private.write_audit` from triggers and functions, never directly by clients.

A database superuser (the Supabase project owner) can always bypass application controls. Protect the project owner account with two-factor authentication, restrict dashboard access, and keep off-site encrypted backups so tampering can be detected by comparing chains.

## Web application

- Security headers on every response:
  - `Content-Security-Policy`: scripts and styles from self; connections only to self and the Supabase project; `object-src 'none'`; `frame-ancestors 'self'`.
  - HSTS (2 years, preload).
  - `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, a strict referrer policy and a restrictive permissions policy.
- Every server action re-checks the session and permissions, then parses its input with strict typed parsers (amounts to kobo, DD/MM/YYYY dates, percentages, enumerations). Database check constraints and function validation reject anything that slips through. Errors shown to users are mapped to plain-language messages; stack traces are never returned.
- Rate limiting:
  - sign-in and auth posts: 20 a minute per IP
  - API: 240 a minute per IP
  - report exports: 30 a minute per user

  The limiter is in-memory per instance; add an edge or WAF rate limit in production.
- CSV and Excel exports neutralise formula injection (`=`, `+`, `-`, `@` prefixes).
- `/api/cron` requires `Authorization: Bearer $CRON_SECRET`, compared in constant time.
- The service worker caches only static assets, never pages or API responses containing data.

## Tests that cover these controls

`npm run test:db` runs the SQL suite against a fresh database built from the migrations. It covers:

- RLS isolation between companies and between clients
- the confidential-finance filter and its MFA requirement
- privilege-escalation guards and suspension
- maker-checker approval and approval limits
- compliance blocks
- ledger balance, immutability of posted transactions, reversals and internal transfers
- update-with-reason and audit chain integrity, including document downloads

`npm test` covers money arithmetic, the allocation engine, encryption (including tamper detection), statement import and report rendering.

## Pre-production review checklist

- [ ] Run `npm run test:db`, `npm test`, `npm run typecheck` and `npm run build`
- [ ] Confirm Supabase settings match [DEPLOYMENT.md](DEPLOYMENT.md) §1: sign-up off, TOTP on, token-hash templates, SMTP
- [ ] Try the REST API directly with a Case Officer token: no access to unassigned companies, confidential allocations, audit logs or settings
- [ ] Try with an aal1 token for an MFA-required user: no data
- [ ] Download a confidential document as a non-cleared user: 403
- [ ] Check that `SUPABASE_SERVICE_ROLE_KEY` does not appear in `.next/static`
- [ ] Rotate `CRON_SECRET` and the Supabase keys if they were ever shared during setup
- [ ] Enable PITR and off-site encrypted backups; perform one restore drill
- [ ] Enable a WAF or edge rate limiting on the hosting platform
- [ ] Turn on two-factor authentication for the Supabase organisation and the Vercel team
