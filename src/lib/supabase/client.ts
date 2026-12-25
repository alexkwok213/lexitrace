import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseConfig } from "./config";

export function createClient() {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    throw new Error("Supabase environment variables are not configured");
  }
  return createBrowserClient(cfg.url, cfg.publishableKey);
}
