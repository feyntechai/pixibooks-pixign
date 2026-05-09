import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { serverConfig } from "@/lib/config";
import * as schema from "./schema";

type Db = NodePgDatabase<typeof schema>;

let _db: Db | null = null;

function getDb(): Db {
  if (_db) return _db;
  const cfg = serverConfig();
  // Pooler URL on port 6543 — used for app runtime.
  const pool = new Pool({ connectionString: cfg.db.url });
  _db = drizzle(pool, { schema });
  return _db;
}

// Lazy proxy so `import { db }` works everywhere without change, but actual
// connection setup is deferred until the first property access. This is required
// because Next 14's "Collecting page data" build step imports every route
// module — if init ran here, build would fail before fly secrets are mounted.
export const db: Db = new Proxy({} as Db, {
  get(_t, prop, receiver) {
    return Reflect.get(getDb() as unknown as object, prop, receiver);
  },
});
