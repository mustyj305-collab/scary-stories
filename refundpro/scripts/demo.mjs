#!/usr/bin/env node
// Loads or clears the fictional demonstration data set.
//
// Demo data must live in a SEPARATE Supabase project. Both the SQL seed and
// public.admin_clear_demo_data() refuse to run unless
// system_settings.environment = 'demo'. That setting cannot be changed from
// the application; mark a fresh, empty project as a demo once with:
//
//   node --env-file=.env.local scripts/demo.mjs mark-demo
//
// Usage: npm run demo:seed | npm run demo:clear
// Requires psql on PATH and DATABASE_URL (direct Postgres connection string).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = process.env.DATABASE_URL;
const cmd = process.argv[2];

function die(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}
function psql(args, input) {
  const r = spawnSync('psql', ['-v', 'ON_ERROR_STOP=1', '-q', '-X', '-At', db, ...args], {
    encoding: 'utf8', input,
  });
  if (r.error) die(`Could not run psql: ${r.error.message}`);
  if (r.status !== 0) die((r.stderr || r.stdout).trim());
  return r.stdout.trim();
}

if (!db) die('DATABASE_URL must be set.');
if (!['seed', 'clear', 'mark-demo', 'status'].includes(cmd)) {
  die('Usage: demo.mjs seed | clear | status | mark-demo');
}

const env = psql(['-c', "select value #>> '{}' from public.system_settings where key = 'environment'"]);

if (cmd === 'status') {
  const n = psql(['-c', 'select count(*) from public.companies']);
  console.log(`environment: ${env}\ncompanies:   ${n}`);
  process.exit(0);
}

if (cmd === 'mark-demo') {
  if (env === 'demo') { console.log('✔ Already a demo environment.'); process.exit(0); }
  const counts = psql(['-c',
    'select (select count(*) from public.companies) + (select count(*) from public.transactions) + (select count(*) from public.documents)']);
  if (counts !== '0') {
    die('This database already holds companies, transactions or documents. It looks like a production ' +
        'database and will not be marked as a demo. Create a separate Supabase project for the demo.');
  }
  psql(['-c', "update public.system_settings set value = '\"demo\"' where key = 'environment'"]);
  console.log('✔ Database marked as a DEMO environment. A "DEMO" banner is shown in the application.');
  process.exit(0);
}

if (env !== 'demo') {
  die(`This database is configured as "${env}", not "demo". Demo data is only allowed in a separate demo project.`);
}

if (cmd === 'seed') {
  const out = psql(['-f', path.join(root, 'supabase/seed/demo.sql')]);
  if (out) console.log(out);
  console.log('✔ Demo data loaded.');
} else {
  // Run as the first active Super Admin so the clear is attributed in the audit trail.
  psql([], `
    select set_config('request.jwt.claims', json_build_object(
      'sub', (select p.id from public.profiles p join public.roles r on r.id = p.role_id
               where r.key = 'super_admin' and p.status = 'active' order by p.created_at limit 1),
      'role', 'authenticated', 'aal', 'aal2')::text, false);
    select public.admin_clear_demo_data();
  `);
  console.log('✔ Demo data cleared. Users, settings and the audit trail were kept.');
}
