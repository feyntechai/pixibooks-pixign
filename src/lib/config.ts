import { z } from "zod";

const PublicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

const ServerSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(1),
  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().min(1).optional(),
  OWNER_EMAIL: z.string().email().optional(),
  OWNER_PASSWORD: z.string().min(1).optional(),
  APP_SECRET: z.string().min(32),
  CRON_SECRET: z.string().min(32).optional(),
});

function parseOrThrow<T>(schema: z.ZodType<T>, env: Record<string, string | undefined>, label: string): T {
  const result = schema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid ${label} environment:\n${issues}`);
  }
  return result.data;
}

const publicEnv = parseOrThrow(PublicSchema, {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
}, "public");

export const publicConfig = {
  supabase: {
    url: publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  },
} as const;

let _serverConfig: {
  supabase: { url: string; publishableKey: string; secretKey: string };
  db: { url: string; directUrl: string };
  owner: { email: string; password: string };
  app: { secret: string };
  cron: { secret: string };
} | null = null;

export function serverConfig() {
  if (typeof window !== "undefined") {
    throw new Error("serverConfig() called on the client — server-only env access leaked");
  }
  if (_serverConfig) return _serverConfig;
  const s = parseOrThrow(ServerSchema, {
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
    OWNER_EMAIL: process.env.OWNER_EMAIL,
    OWNER_PASSWORD: process.env.OWNER_PASSWORD,
    APP_SECRET: process.env.APP_SECRET,
    CRON_SECRET: process.env.CRON_SECRET,
  }, "server");
  _serverConfig = {
    supabase: { url: publicEnv.NEXT_PUBLIC_SUPABASE_URL, publishableKey: publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, secretKey: s.SUPABASE_SECRET_KEY },
    db: { url: s.DATABASE_URL, directUrl: s.DIRECT_URL ?? s.DATABASE_URL },
    owner: { email: s.OWNER_EMAIL ?? "", password: s.OWNER_PASSWORD ?? "" },
    app: { secret: s.APP_SECRET },
    cron: { secret: s.CRON_SECRET ?? s.APP_SECRET },
  };
  return _serverConfig;
}
