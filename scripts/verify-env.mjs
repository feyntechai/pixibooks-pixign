import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { Client } from 'pg';

// Lightweight .env.local loader (no dotenv dep needed for a one-shot script).
for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

const required = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'DATABASE_URL',
  'DIRECT_URL',
  'OWNER_EMAIL',
  'OWNER_PASSWORD',
  'APP_SECRET',
  'CRON_SECRET',
];

console.log('=== Env presence ===');
let missing = 0;
for (const k of required) {
  const present = !!process.env[k];
  console.log(`  ${present ? 'OK ' : 'MISS'}  ${k}${present ? '' : '  <-- missing'}`);
  if (!present) missing++;
}
if (missing) {
  console.error(`\n${missing} required env var(s) missing. Fix .env.local and retry.`);
  process.exit(1);
}

console.log('\n=== Supabase API (secret key) ===');
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
try {
  const { data, error } = await sb.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (error) throw error;
  console.log(`  OK   admin.listUsers responded; existing users: ${data.users.length === 0 ? '0 (clean project)' : data.users.length + '+'}`);
} catch (e) {
  console.error('  FAIL admin.listUsers:', e.message);
  process.exit(2);
}

try {
  const { data, error } = await sb.storage.listBuckets();
  if (error) throw error;
  console.log(`  OK   storage.listBuckets responded; existing buckets: [${data.map(b => b.name).join(', ') || 'none'}]`);
} catch (e) {
  console.error('  FAIL storage.listBuckets:', e.message);
  process.exit(2);
}

console.log('\n=== Postgres (DIRECT_URL — needed for drizzle-kit migrate) ===');
const direct = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
try {
  await direct.connect();
  const r = await direct.query('select current_database() as db, version() as v');
  console.log(`  OK   connected; db=${r.rows[0].db}; version=${r.rows[0].v.split(' ').slice(0, 2).join(' ')}`);
  await direct.end();
} catch (e) {
  console.error('  FAIL DIRECT_URL connect:', e.message);
  process.exit(3);
}

console.log('\n=== Postgres (DATABASE_URL — pooler, used by app) ===');
const pooled = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
try {
  await pooled.connect();
  const r = await pooled.query('select 1 as one');
  console.log(`  OK   pooled connected; select returned ${r.rows[0].one}`);
  await pooled.end();
} catch (e) {
  console.error('  FAIL DATABASE_URL connect:', e.message);
  process.exit(4);
}

console.log('\nAll checks passed. Phase 1 unblocked.');
