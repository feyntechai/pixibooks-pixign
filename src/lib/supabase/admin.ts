import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverConfig } from "@/lib/config";

let _admin: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (_admin) return _admin;
  const cfg = serverConfig(); // throws if called from a client bundle

  _admin = createClient(cfg.supabase.url, cfg.supabase.secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return _admin;
}
