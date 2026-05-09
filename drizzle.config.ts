import "dotenv/config";
import { config as loadDotenv } from "dotenv";
import type { Config } from "drizzle-kit";

loadDotenv({ path: ".env.local" });

if (!process.env.DIRECT_URL) {
  throw new Error("DIRECT_URL is required for drizzle-kit (DDL must run on the direct connection, not the pooler).");
}

export default {
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DIRECT_URL,
  },
} satisfies Config;
