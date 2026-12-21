#!/usr/bin/env node
// Secure first activation of the Super Admin account.
//
// Sends a Supabase invitation e-mail to SUPER_ADMIN_EMAIL. The link proves
// ownership of the mailbox, then takes the user to /auth/set-password and on
// to mandatory two-factor enrolment. The database trigger
// private.handle_new_auth_user() grants the Super Admin role only to the
// address stored in system_settings.super_admin_email, and only while no
// Super Admin exists, so this script cannot be used to create a second one.
//
// Usage: npm run bootstrap:superadmin            (reads .env.local)
//        npm run bootstrap:superadmin -- --resend
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, '');
const email = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
const resend = process.argv.includes('--resend');

function die(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

if (!url || !key) die('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.');
if (!appUrl) die('NEXT_PUBLIC_APP_URL must be set (the invitation link returns there).');
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) die('SUPER_ADMIN_EMAIL is missing or invalid.');

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: setting, error: settingErr } = await admin
  .from('system_settings').select('value').eq('key', 'super_admin_email').maybeSingle();
if (settingErr) die(`Could not read system settings: ${settingErr.message}. Have the migrations been applied?`);
const configured = String(setting?.value ?? '').toLowerCase();
if (configured !== email) {
  die(`SUPER_ADMIN_EMAIL (${email}) does not match the address configured in the database (${configured}).\n` +
      '  Change it in the database (SQL editor, as the project owner) before bootstrapping:\n' +
      `  update public.system_settings set value = '"${email}"' where key = 'super_admin_email';`);
}

const { data: saRole } = await admin.from('roles').select('id').eq('key', 'super_admin').single();
const { data: existing } = await admin
  .from('profiles').select('id, email, status').eq('role_id', saRole.id);

const active = (existing || []).find((p) => p.status === 'active');
if (active) {
  console.log(`✔ A Super Admin is already active (${active.email}). Nothing to do.`);
  console.log('  Use "Forgot password" on the sign-in page if the password has been lost.');
  process.exit(0);
}

const redirectTo = `${appUrl}/auth/callback?next=/auth/set-password`;
const pending = (existing || []).find((p) => p.email === email);

if (pending && !resend) {
  console.log(`An invitation was already sent to ${email} and has not been accepted yet.`);
  console.log('Run again with --resend to send a fresh link.');
  process.exit(0);
}

if (pending) {
  // Unconfirmed invitee: a new invitation replaces the old link.
  const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: { full_name: 'Super Admin' } });
  if (error) {
    // Some Supabase versions refuse to re-invite; fall back to a recovery link.
    const { error: e2 } = await admin.auth.resetPasswordForEmail(email, { redirectTo });
    if (e2) die(`Could not resend: ${error.message} / ${e2.message}`);
  }
  console.log(`✔ A new activation link has been sent to ${email}.`);
  process.exit(0);
}

const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (users?.users?.some((u) => (u.email || '').toLowerCase() === email)) {
  die(`An account for ${email} already exists but is not a Super Admin. ` +
      'Remove that auth user in the Supabase dashboard, then run this script again.');
}

const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: { full_name: 'Super Admin' } });
if (error) die(`Invitation failed: ${error.message}`);

const { data: check } = await admin
  .from('profiles').select('id').eq('email', email).eq('role_id', saRole.id).maybeSingle();
if (!check) die('The account was created but did not receive the Super Admin role. Check the database trigger.');

console.log(`✔ Activation e-mail sent to ${email}.`);
console.log('  1. Open the link in that mailbox (it expires — re-run with --resend if needed).');
console.log('  2. Choose a strong password.');
console.log('  3. Enrol an authenticator app; two-factor authentication is mandatory for the Super Admin.');
