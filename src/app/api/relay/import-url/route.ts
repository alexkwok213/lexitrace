import { normalizePageUrl, routeFor, validSignature } from "@/lib/import-routing";
import { extractPublicPage, WebImportError } from "@/lib/web-fetch";
import { hasJsonContentType } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 25;

// Only host the extraction endpoint on the overseas deployment. No sessions, DB access or forwarding.
export async function POST(request: Request) {
  const secret = process.env.LEXITRACE_RELAY_SECRET || "";
  if (!process.env.VERCEL || secret.length < 32) return new Response(null, { status: 404 });
  if (!hasJsonContentType(request) || !request.headers.has("x-lexi-signature")) return new Response(null, { status: 401 });
  if (Number(request.headers.get("content-length")) > 10000) return new Response(null, { status: 413 });
  const body = await request.text();
  if (body.length > 10000 || !validSignature(body, request.headers, secret)) return new Response(null, { status: 401 });
  try {
    const url = normalizePageUrl(JSON.parse(body).url);
    if (routeFor(url) === "direct") return new Response(null, { status: 403 });
    const article = await extractPublicPage(url.href, request.signal);
    const result = JSON.stringify(article);
    if (Buffer.byteLength(result) > 4 * 1024 * 1024) return new Response(null, { status: 413 });
    return new Response(result, { headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" } });
  } catch (error) {
    return new Response(null, { status: error instanceof WebImportError ? error.status : 400 });
  }
}
