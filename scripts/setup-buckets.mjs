import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

const dryRun = process.argv.includes("--dry-run");

const buckets = [
  { name: "photos",      public: false, fileSizeLimit: 25 * 1024 * 1024, allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] },
  { name: "book-assets", public: false, fileSizeLimit:  5 * 1024 * 1024, allowedMimeTypes: ["application/json", "image/png", "image/jpeg", "image/webp"] },
  { name: "order-pdfs",  public: false, fileSizeLimit: 50 * 1024 * 1024, allowedMimeTypes: ["application/pdf"] },
];

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { data: existing, error: listErr } = await sb.storage.listBuckets();
if (listErr) { console.error("listBuckets failed:", listErr.message); process.exit(1); }
const existingNames = new Set(existing.map((b) => b.name));

console.log(`${dryRun ? "[dry-run] " : ""}Existing buckets: [${[...existingNames].join(", ") || "none"}]`);

let created = 0, skipped = 0;
for (const b of buckets) {
  if (existingNames.has(b.name)) {
    console.log(`  skip   ${b.name} (already exists)`);
    skipped++;
    continue;
  }
  if (dryRun) {
    console.log(`  would-create   ${b.name}  (private, ${(b.fileSizeLimit / 1024 / 1024)}MB)`);
    continue;
  }
  const { error } = await sb.storage.createBucket(b.name, {
    public: b.public,
    fileSizeLimit: b.fileSizeLimit,
    allowedMimeTypes: b.allowedMimeTypes,
  });
  if (error) { console.error(`  FAIL   ${b.name}: ${error.message}`); process.exit(2); }
  console.log(`  created   ${b.name}`);
  created++;
}

console.log(`\n${dryRun ? "[dry-run] " : ""}Done. created=${created} skipped=${skipped}`);
