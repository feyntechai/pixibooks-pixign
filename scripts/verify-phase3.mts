import { readFileSync, existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

let failed = 0;

console.log("=== Files removed ===");
const removed = [
  "src/lib/auth.ts",
  "src/lib/googleDrive.ts",
  "src/lib/googleSheets.ts",
  "src/lib/googleConnectivityCheck.ts",
  "src/lib/orderDrive.ts",
  "src/lib/orderPdf.ts",
  "src/types/next-auth.d.ts",
  "src/app/api/auth/[...nextauth]",
];
for (const p of removed) {
  if (!existsSync(p)) console.log(`  OK   ${p} gone`);
  else { console.log(`  FAIL ${p} still exists`); failed++; }
}

console.log("\n=== Files added ===");
const added = [
  "src/middleware.ts",
  "src/lib/auth-server.ts",
  "src/lib/auth-client.ts",
  "src/app/auth/callback/route.ts",
];
for (const p of added) {
  if (existsSync(p)) console.log(`  OK   ${p}`);
  else { console.log(`  FAIL ${p} missing`); failed++; }
}

console.log("\n=== package.json: NextAuth removed ===");
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const banned = ["next-auth", "@auth/drizzle-adapter", "bcryptjs", "@types/bcryptjs", "googleapis"];
for (const dep of banned) {
  if (pkg.dependencies?.[dep] || pkg.devDependencies?.[dep]) {
    console.log(`  FAIL ${dep} still in package.json`); failed++;
  } else {
    console.log(`  OK   ${dep} removed`);
  }
}
const required = ["@supabase/supabase-js", "@supabase/ssr", "zod", "dotenv", "drizzle-orm", "drizzle-kit", "pg"];
for (const dep of required) {
  if (pkg.dependencies?.[dep] || pkg.devDependencies?.[dep]) {
    console.log(`  OK   ${dep} present`);
  } else {
    console.log(`  FAIL ${dep} missing`); failed++;
  }
}

console.log("\n=== Owner can sign in via Supabase Auth ===");
const browserSb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const signIn = await browserSb.auth.signInWithPassword({
  email: process.env.OWNER_EMAIL!,
  password: process.env.OWNER_PASSWORD!,
});
if (signIn.error || !signIn.data.session) {
  console.log(`  FAIL signInWithPassword: ${signIn.error?.message}`); failed++;
} else {
  console.log(`  OK   signed in as ${signIn.data.user!.email}`);
  console.log(`  OK   got access_token (${signIn.data.session.access_token.substring(0, 20)}…) — middleware can read this cookie`);
}

console.log("\n=== Owner profile flagged as admin ===");
const pg = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
await pg.connect();
const r = await pg.query("SELECT id, email, is_admin FROM profiles WHERE email = $1", [process.env.OWNER_EMAIL]);
if (r.rows.length === 1 && r.rows[0].is_admin === true) {
  console.log(`  OK   ${r.rows[0].email} (is_admin=true)`);
} else {
  console.log(`  FAIL profile row: ${JSON.stringify(r.rows[0])}`); failed++;
}

console.log("\n=== Signup endpoint shape (no live server — test admin createUser path) ===");
const adminSb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const probeEmail = `phase3-probe-${Date.now()}@example.test`;
const probeCreate = await adminSb.auth.admin.createUser({
  email: probeEmail, password: "ProbePass123!", email_confirm: true,
  user_metadata: { name: "Probe User", phone: "+91-99999-99999" },
});
if (probeCreate.error || !probeCreate.data.user) {
  console.log(`  FAIL createUser: ${probeCreate.error?.message}`); failed++;
} else {
  const uid = probeCreate.data.user.id;
  const probe = await pg.query("SELECT id, email, is_admin FROM profiles WHERE id = $1", [uid]);
  if (probe.rows[0]?.email === probeEmail && probe.rows[0]?.is_admin === false) {
    console.log(`  OK   probe profile auto-created (id=${uid.substring(0,8)}…, is_admin=false)`);
  } else {
    console.log(`  FAIL probe profile shape: ${JSON.stringify(probe.rows[0])}`); failed++;
  }
  await adminSb.auth.admin.deleteUser(uid);
  const after = await pg.query("SELECT id FROM profiles WHERE id = $1", [uid]);
  if (after.rows.length === 0) console.log("  OK   deletion cascaded");
  else { console.log("  FAIL probe profile not cascaded"); failed++; }
}

await pg.end();

if (failed) { console.error(`\n${failed} check(s) failed.`); process.exit(failed); }
console.log("\nPhase 3 verification: all green.");
