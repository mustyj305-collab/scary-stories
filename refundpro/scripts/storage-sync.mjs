#!/usr/bin/env node
// Copies every object in the private Supabase Storage buckets to a local
// directory (backup) or back from it (restore). Used by backup.sh / restore.sh.
//
//   node scripts/storage-sync.mjs download <dir>
//   node scripts/storage-sync.mjs upload   <dir>     (existing objects are kept)
import { createClient } from '@supabase/supabase-js';
import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const BUCKETS = ['documents', 'chat', 'branding'];
const [mode, dir] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set'); process.exit(1); }
if (!['download', 'upload'].includes(mode) || !dir) { console.error('Usage: storage-sync.mjs download|upload <dir>'); process.exit(1); }

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function* walk(bucket, prefix = '') {
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw new Error(`${bucket}/${prefix}: ${error.message}`);
    for (const item of data) {
      const p = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) yield* walk(bucket, p); // folder
      else yield p;
    }
    if (data.length < 1000) break;
  }
}

async function* localFiles(base, rel = '') {
  let entries = [];
  try { entries = await readdir(path.join(base, rel), { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) yield* localFiles(base, r);
    else yield r;
  }
}

let n = 0;
for (const bucket of BUCKETS) {
  const base = path.join(dir, bucket);
  if (mode === 'download') {
    for await (const p of walk(bucket)) {
      if (p.split('/').some((s) => s === '..')) continue;
      const { data, error } = await sb.storage.from(bucket).download(p);
      if (error) throw new Error(`${bucket}/${p}: ${error.message}`);
      const dest = path.join(base, p);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, Buffer.from(await data.arrayBuffer()));
      n++;
    }
  } else {
    for await (const p of localFiles(base)) {
      const body = await readFile(path.join(base, p));
      const { error } = await sb.storage.from(bucket).upload(p, body, { upsert: false });
      if (error && !/exists|duplicate/i.test(error.message)) throw new Error(`${bucket}/${p}: ${error.message}`);
      n++;
    }
  }
}
console.log(`storage ${mode}: ${n} object(s)`);
