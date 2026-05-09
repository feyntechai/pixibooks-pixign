import { createBrowserClient } from "@supabase/ssr";
import { publicConfig } from "@/lib/config";

export function createSupabaseBrowserClient() {
  return createBrowserClient(publicConfig.supabase.url, publicConfig.supabase.publishableKey);
}
