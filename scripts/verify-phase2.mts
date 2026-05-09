import { readFileSync } from "node:fs";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

const expectedTables = ["profiles", "addresses", "photos", "books", "book_photos", "orders", "fulfillment_jobs"];
let failed = 0;

const pg = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
await pg.connect();

console.log("=== Tables in public schema ===");
const r = await pg.query<{ table_name: string }>(
  "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name"
);
const got = new Set(r.rows.map((x) => x.table_name));
for (const t of expectedTables) {
  if (got.has(t)) console.log(`  OK   ${t}`);
  else { console.log(`  MISS ${t}`); failed++; }
}

console.log("\n=== Cross-schema FK profiles.id -> auth.users(id) ===");
const fk = await pg.query<{ confrelid: string; confdeltype: string }>(`
  SELECT cl.relname AS confrelid, c.confdeltype
  FROM pg_constraint c
  JOIN pg_class cl ON cl.oid = c.confrelid
  JOIN pg_namespace n ON n.oid = cl.relnamespace
  WHERE c.conname = 'profiles_id_auth_users_fk' AND n.nspname = 'auth'
`);
if (fk.rows[0]?.confrelid === "users" && fk.rows[0]?.confdeltype === "c") {
  console.log("  OK   FK present, ON DELETE CASCADE");
} else { console.log("  FAIL FK missing or wrong delete action"); failed++; }

console.log("\n=== Trigger on auth.users ===");
const trg = await pg.query<{ tgname: string }>(
  `SELECT tgname FROM pg_trigger WHERE tgname = 'on_auth_user_created' AND tgrelid = 'auth.users'::regclass`
);
if (trg.rows.length === 1) console.log("  OK   on_auth_user_created exists");
else { console.log("  FAIL trigger missing"); failed++; }

console.log("\n=== RLS on public tables ===");
const rls = await pg.query<{ relname: string; relrowsecurity: boolean }>(
  `SELECT c.relname, c.relrowsecurity
   FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1)`,
  [expectedTables]
);
for (const row of rls.rows) {
  if (row.relrowsecurity) console.log(`  OK   ${row.relname} (RLS on)`);
  else { console.log(`  FAIL ${row.relname} (RLS off)`); failed++; }
}

console.log("\n=== End-to-end: signup auto-creates profile ===");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const probeEmail = `phase2-probe-${Date.now()}@example.test`;
const { data: created, error: createErr } = await sb.auth.admin.createUser({
  email: probeEmail, password: "TempPassPhase2!", email_confirm: true,
});
if (createErr || !created?.user) { console.log(`  FAIL admin.createUser: ${createErr?.message}`); failed++; }
else {
  const uid = created.user.id;
  const profileRow = await pg.query("SELECT id, email FROM profiles WHERE id = $1", [uid]);
  if (profileRow.rows.length === 1 && profileRow.rows[0].email === probeEmail) {
    console.log(`  OK   profile auto-created for new auth user (${probeEmail})`);
  } else {
    console.log(`  FAIL profile NOT created for ${uid}`); failed++;
  }
  // cleanup
  await sb.auth.admin.deleteUser(uid);
  const after = await pg.query("SELECT id FROM profiles WHERE id = $1", [uid]);
  if (after.rows.length === 0) console.log("  OK   ON DELETE CASCADE removed profile after auth user delete");
  else { console.log("  FAIL profile not cascaded on auth user delete"); failed++; }
}

await pg.end();
if (failed) { console.error(`\n${failed} check(s) failed.`); process.exit(failed); }
console.log("\nPhase 2 verification: all green.");
