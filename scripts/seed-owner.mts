import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

const email = process.env.OWNER_EMAIL;
const password = process.env.OWNER_PASSWORD;
if (!email || !password) {
  console.error("OWNER_EMAIL and OWNER_PASSWORD must be set in .env.local");
  process.exit(1);
}

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

console.log(`Seeding owner: ${email}`);

const list = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (list.error) { console.error("listUsers:", list.error.message); process.exit(2); }
const existing = list.data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());

let userId: string;
if (existing) {
  console.log(`  found existing user (${existing.id}) — updating password to match env and ensuring email_confirmed`);
  const upd = await sb.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
  if (upd.error) { console.error("updateUser:", upd.error.message); process.exit(3); }
  userId = existing.id;
} else {
  console.log("  no existing owner — creating");
  const created = await sb.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data?.user) { console.error("createUser:", created.error?.message); process.exit(4); }
  userId = created.data.user.id;
  console.log(`  created auth user ${userId}`);
}

// The on_auth_user_created trigger creates a profile row; flip is_admin=true via DB.
const pg = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
await pg.connect();
const r = await pg.query("UPDATE profiles SET is_admin = true, updated_at = now() WHERE id = $1 RETURNING id, email, is_admin", [userId]);
await pg.end();

if (r.rows.length === 0) {
  console.error("  FAIL profiles row not found for user id — trigger may not have fired");
  process.exit(5);
}
console.log(`  OK   profile flagged as admin: ${r.rows[0].email} (is_admin=${r.rows[0].is_admin})`);
console.log("\nOwner seeded.");
