import { hasJsonContentType, isSameOriginRequest } from "@/lib/security";
import { importPage, normalizePageUrl } from "@/lib/import-routing";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { WebImportError } from "@/lib/web-fetch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 35;

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "拒绝跨站请求" }, { status: 403 });
  if (!hasJsonContentType(request)) return Response.json({ error: "请使用 application/json" }, { status: 415 });
  if (Number(request.headers.get("content-length")) > 16384) return new Response(null, { status: 413 });
  let rateKey = `import-url:ip:${clientIpFromRequest(request)}`;
  let limit = 10;
  let windowMs = 10 * 60_000;
  if (isSupabaseConfigured()) {
    const { user } = await getAuthenticatedUser(request, { skipUsernameLookup: true }).catch(() => ({ user: null }));
    if (user?.id) {
      rateKey = `import-url:u:${user.id}`;
      limit = 30;
      windowMs = 5 * 60_000;
    }
  }
  const rl = checkRateLimit(rateKey, { limit, windowMs });
  if (!rl.allowed) {
    return Response.json(
      { error: "网页抓取请求过于频繁，请稍后再试。" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }
  try {
    const input = await request.json().catch(() => null);
    const data = await importPage(normalizePageUrl(input?.url), request.signal);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const known = error instanceof WebImportError;
    return Response.json({ error: known ? error.message : "网页抓取失败，请稍后重试或使用剪藏插件。" },
      { status: known ? error.status : 502 });
  }
}
