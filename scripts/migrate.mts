import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import crypto from "node:crypto";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, "..", "drizzle");

const files = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

if (files.length === 0) {
  console.log("No migration files found in drizzle/.");
  process.exit(0);
}

const client = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
await client.connect();

await client.query(`
  CREATE TABLE IF NOT EXISTS _pixibooks_migrations (
    name        text PRIMARY KEY,
    sha256      text NOT NULL,
    applied_at  timestamptz NOT NULL DEFAULT now()
  )
`);

const applied = new Map<string, string>();
const r = await client.query<{ name: string; sha256: string }>("SELECT name, sha256 FROM _pixibooks_migrations");
for (const row of r.rows) applied.set(row.name, row.sha256);

let appliedCount = 0;
for (const file of files) {
  const sql = readFileSync(join(migrationsDir, file), "utf8");
  const hash = crypto.createHash("sha256").update(sql).digest("hex");
  const prev = applied.get(file);
  if (prev) {
    if (prev !== hash) {
      console.error(`  HASH MISMATCH  ${file}\n    applied: ${prev}\n    file:    ${hash}\n    Migration files are immutable once applied. Create a new migration instead.`);
      process.exit(2);
    }
    console.log(`  skip   ${file}`);
    continue;
  }

  console.log(`  apply  ${file}`);
  try {
    await client.query("BEGIN");
    // Drizzle-kit emits "--> statement-breakpoint" between statements; pg-node accepts the whole blob fine.
    await client.query(sql);
    await client.query("INSERT INTO _pixibooks_migrations (name, sha256) VALUES ($1, $2)", [file, hash]);
    await client.query("COMMIT");
    appliedCount++;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(`  FAIL   ${file}: ${(e as Error).message}`);
    process.exit(3);
  }
}

await client.end();
console.log(`\nDone. applied=${appliedCount} skipped=${files.length - appliedCount}`);
