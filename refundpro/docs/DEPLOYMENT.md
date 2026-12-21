# Installation and deployment

The recommended production setup is a **Supabase** project (database, auth, storage, realtime) plus **Vercel** for the Next.js application. Any Node.js host that can run `next start` and call `/api/cron` on a schedule works as well.

Keep **three separate Supabase projects**: production, staging and demo. Never load demo data into production.

---

## 1. Supabase project

1. Create a project at supabase.com. Choose the region closest to Nigeria that your plan offers, e.g. `eu-west-2` (London) or `af-south-1` where available. Pick a strong database password and keep it in a password manager.
2. Apply the database schema from this repository:
   ```bash
   supabase login
   supabase link --project-ref <project-ref>
   supabase db push              # applies supabase/migrations/* in order
   ```
   Without the CLI, run each file in `supabase/migrations/` in name order in the SQL editor.
   The migrations create the private storage buckets (`documents`, `chat`) and the public `branding` bucket (logo only) with their policies.
3. **Authentication → Sign In / Providers**
   - Email provider: **enabled**. **Allow new users to sign up: off** (users join by invitation only). **Confirm email: on**. **Secure email change: on**.
   - All other providers: off.
   - Password: minimum length **12**, requirements **lowercase, uppercase, digits and symbols**. Leaked-password protection: on, if your plan has it.
4. **Authentication → Multi-Factor**: TOTP (app authenticator) **enabled** for enrolment and verification.
5. **Authentication → Sessions** (paid plans): time-box user sessions at `24h` and the inactivity timeout at `8h`. RefundPro also signs users out after the idle time set in **Settings → Security & notifications** (default 30 minutes).
6. **Authentication → URL Configuration**
   - **Site URL** = your application URL, e.g. `https://refundpro.example.com`. The e-mail templates build their links from it, so it must match `NEXT_PUBLIC_APP_URL`.
   - **Redirect URLs**: add `https://refundpro.example.com/auth/callback`.
7. **Authentication → Email Templates**: replace the **Invite user**, **Reset password** and **Change email address** templates with the HTML from `supabase/templates/invite.html`, `recovery.html` and `email_change.html`. Use the subjects listed in `supabase/config.toml`. These templates link with a `token_hash` that the server verifies. **Without them, invitation links will not sign the user in.**
8. **Authentication → SMTP Settings**: configure your own SMTP provider (e.g. Amazon SES, Postmark, Mailgun or Zoho). Supabase's built-in mailer only sends a handful of messages an hour and only to team members.
9. **Project Settings → API**: copy the project URL, the `anon` public key and the `service_role` key. The service-role key is **server-only** and is never sent to browsers.
10. **Project Settings → Database**: copy the direct connection string (port 5432) for backups (`DATABASE_URL`).
11. Point-in-time recovery: enable PITR on a paid plan for production (see [BACKUP_RECOVERY.md](BACKUP_RECOVERY.md)).

## 2. Environment variables

Copy `.env.example` and fill in every value.

| Variable | Where | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | app | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | app | Public key. Every request it makes is still bound by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | app (server), scripts | **Secret.** Used only on the server: invitations, private file streaming after a permission check, scheduled jobs |
| `NEXT_PUBLIC_APP_URL` | app, scripts | `https://…`, no trailing slash |
| `BANK_DATA_ENCRYPTION_KEY` | app (server) | 32 random bytes, base64. Encrypts bank account numbers with AES-256-GCM. **If it is lost, stored account numbers cannot be read.** Keep a copy in your password manager, separate from backups |
| `CRON_SECRET` | app, scheduler | 32+ random characters, e.g. `openssl rand -hex 32`. The endpoint stays disabled if it is unset or shorter than 16 |
| `SUPER_ADMIN_EMAIL` | scripts | `mustyjabo@gmail.com` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | app (server) | Application notifications: reminders, approvals, daily digest. They contain links only, never financial figures |
| `DATABASE_URL` | scripts | Direct Postgres connection, for backups and demo scripts |
| `BACKUP_PASSPHRASE` | backup machine | 20+ characters. Store it separately from the backups |

Generate keys:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # BANK_DATA_ENCRYPTION_KEY
openssl rand -hex 32                                                           # CRON_SECRET
```

## 3. Vercel

1. Import the repository and set the **Root Directory** to `refundpro`.
2. Framework preset: Next.js. Build command `npm run build`, Node.js 22.
3. Add the environment variables above for **Production**. Use different values for Preview, pointed at the staging project.
4. Deploy, then add your custom domain and make sure the Supabase Site URL and redirect URL match it.
5. **Scheduled jobs.** The database runs reminders and alerts every 15 minutes with pg_cron. `vercel.json` calls `GET /api/cron` once a day at 07:00 Lagos time (the most the Hobby plan allows), which also sends queued e-mails; for faster e-mail delivery set it to `*/15 * * * *` on Pro, or use an external scheduler. That run handles reminders, overdue and stage-escalation alerts, document expiry, e-mail delivery and the daily 07:00 digest. Vercel sends `Authorization: Bearer $CRON_SECRET` automatically.
   - The Hobby plan runs crons at most once a day. On Hobby, either upgrade to Pro or use any external scheduler (GitHub Actions, cron-job.org, a server crontab) that calls:
     ```bash
     curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://refundpro.example.com/api/cron
     ```
6. **Rate limiting.** The built-in limiter runs per server instance. For production, also enable Vercel's firewall or WAF rate limits on `/login`, `/auth/*` and `/api/*`.

### Other hosts

```bash
npm ci && npm run build && npm start          # behind HTTPS (nginx, Caddy…)
*/15 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://refundpro.example.com/api/cron
```

## 4. Activate the Super Admin

From a trusted machine, with `.env.local` holding the production values:

```bash
npm ci
npm run bootstrap:superadmin
```

The script checks that `SUPER_ADMIN_EMAIL` matches the address stored in the database and that no Super Admin is active, then sends the invitation. The owner of `mustyjabo@gmail.com` opens the link, sets a password and enrols an authenticator app. If the link expires, run it again with `-- --resend`.

To change the Super Admin address **before** activation, run this in the SQL editor as the project owner. It cannot be changed from the application:

```sql
update public.system_settings set value = '"new.address@example.com"' where key = 'super_admin_email';
```

## 5. After the first sign-in

1. **Settings → Organisation & branding**: legal name, address, logo and report colours.
2. **Settings → Approval limits**: review the three default bands, approvers and number of approval levels.
3. **Settings → Allocation percentages**: review the default 50/25/10/10/5 template. Each company's agreement can differ.
4. **Settings → Workflow stages**: expected days per stage, used for overdue escalations.
5. **Bank & Cashbook**: register the organisation's bank accounts and opening balances.
6. **User Management**: invite the team, assign roles, companies and permission overrides, and require two-factor authentication for anyone handling money.
7. Run a test backup ([BACKUP_RECOVERY.md](BACKUP_RECOVERY.md)).

## 6. Updating

```bash
git pull
npm ci
npm test && npm run test:db       # on a machine with PostgreSQL
supabase db push                  # staging first, then production
# then deploy the application (Vercel deploys on push)
```

Take a backup before applying migrations to production. Migrations only add to existing tables or replace functions; none of them deletes financial data.

## 7. Production checklist

- [ ] Sign-up disabled, e-mail confirmation on, TOTP enabled, custom SMTP configured
- [ ] Token-hash e-mail templates installed and Site URL correct (test an invitation end to end)
- [ ] `SUPABASE_SERVICE_ROLE_KEY`, `BANK_DATA_ENCRYPTION_KEY` and `CRON_SECRET` set only as server environment variables, never prefixed `NEXT_PUBLIC_`
- [ ] Copy of `BANK_DATA_ENCRYPTION_KEY` and `BACKUP_PASSPHRASE` stored in a password manager
- [ ] Super Admin activated with two-factor authentication
- [ ] Scheduled job running (check **Tasks & Reminders** notifications and the cron logs)
- [ ] PITR enabled and a first encrypted backup restored successfully in a scratch project
- [ ] `environment` setting is `production` (no DEMO banner)
- [ ] **Audit Logs** shows "Tamper check passed"
