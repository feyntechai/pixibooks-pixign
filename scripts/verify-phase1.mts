import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

const expected = ["photos", "book-assets", "order-pdfs"];
let failed = 0;

console.log("=== Buckets ===");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const list = await sb.storage.listBuckets();
if (list.error) { console.error("FAIL listBuckets:", list.error.message); process.exit(1); }
const names = new Set(list.data.map((b) => b.name));
for (const want of expected) {
  if (names.has(want)) console.log(`  OK   ${want}`);
  else { console.log(`  MISS ${want}`); failed++; }
}

console.log("\n=== src/lib/config.ts (zod parse) ===");
try {
  const cfgMod = await import("../src/lib/config");
  const cfg = cfgMod.serverConfig();
  if (cfg.supabase.secretKey && cfg.db.url && cfg.owner.email && cfg.app.secret && cfg.cron.secret) {
    console.log("  OK   serverConfig() returned a complete object");
  } else {
    console.log("  FAIL serverConfig() missing fields");
    failed++;
  }
} catch (e) {
  console.error("  FAIL", (e as Error).message);
  failed++;
}

console.log("\n=== src/lib/supabase/admin.ts ===");
try {
  const adminMod = await import("../src/lib/supabase/admin");
  const client = adminMod.supabaseAdmin();
  const { data, error } = await client.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (error) throw error;
  console.log(`  OK   supabaseAdmin().auth.admin.listUsers responded; users=${data.users.length}`);
} catch (e) {
  console.error("  FAIL", (e as Error).message);
  failed++;
}

if (failed) { console.error(`\n${failed} check(s) failed.`); process.exit(failed); }
console.log("\nPhase 1 verification: all green.");
