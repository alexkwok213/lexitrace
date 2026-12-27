import { isHostedDeployment } from "@/lib/deployment";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { APP_VERSION } from "@/lib/changelog";

export const dynamic = "force-dynamic";

// Liveness and configuration only. Never return URLs, keys, user data or dependency errors.
export function GET() {
  const hosted = isHostedDeployment();
  const configured = isSupabaseConfigured();
  const relay = Boolean(process.env.LEXITRACE_RELAY_ORIGIN && (process.env.LEXITRACE_RELAY_SECRET?.length || 0) >= 32);
  const ok = process.env.LEXITRACE_HOSTED !== "1" || (hosted && configured && Boolean(process.env.LEXITRACE_SITE_ORIGIN) && relay);
  return Response.json({ ok, version: APP_VERSION, hosted, configured, relay }, {
    status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" },
  });
}
