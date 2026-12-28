import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  getAllowedCorsHeaders,
  hasJsonContentType,
  isExtensionOrSameOriginRequest,
} from "@/lib/security";
import { sanitizeAIProfilesStore } from "@/lib/ai-profiles";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import {
  readCloudAIProfilesStore,
  writeCloudAIProfilesStore,
} from "@/lib/supabase/ai-profiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BODY_BYTES = 256 * 1024;

function jsonWithCors(request: Request, body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      ...getAllowedCorsHeaders(request, "GET, PUT, OPTIONS"),
    },
  });
}

export async function OPTIONS(request: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: getAllowedCorsHeaders(request, "GET, PUT, OPTIONS"),
  });
}

export async function GET(request: Request) {
  if (!isExtensionOrSameOriginRequest(request)) {
    return jsonWithCors(request, { error: "请求来源不被允许" }, 403);
  }

  const { supabase, user } = await getAuthenticatedUser(request, { skipUsernameLookup: true });
  if (!supabase || !user) {
    return jsonWithCors(
      request,
      { error: "请先登录后再同步接口配置", code: "AUTH_REQUIRED" },
      401
    );
  }

  const result = await readCloudAIProfilesStore(supabase, user.id);
  if (result.tableMissing) {
    return jsonWithCors(
      request,
      { error: "接口同步数据表尚未就绪", code: "TABLE_MISSING" },
      503
    );
  }
  if (result.error) {
    return jsonWithCors(request, { error: result.error }, 500);
  }

  return jsonWithCors(request, {
    ok: true,
    store: result.store || { activeId: null, profiles: [] },
    updatedAt: result.updatedAt,
  });
}

export async function PUT(request: Request) {
  if (!isExtensionOrSameOriginRequest(request)) {
    return jsonWithCors(request, { error: "拒绝跨站写入请求" }, 403);
  }
  if (!hasJsonContentType(request)) {
    return jsonWithCors(request, { error: "请使用 application/json" }, 415);
  }
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > MAX_BODY_BYTES) {
    return jsonWithCors(request, { error: "接口配置体积过大" }, 413);
  }

  const { supabase, user } = await getAuthenticatedUser(request, { skipUsernameLookup: true });
  if (!supabase || !user) {
    return jsonWithCors(
      request,
      { error: "请先登录后再同步接口配置", code: "AUTH_REQUIRED" },
      401
    );
  }

  const rl = checkRateLimit(`ai-profiles-put:user:${user.id}`, { limit: 30, windowMs: 5 * 60 * 1000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `配置同步过于频繁，请 ${rl.retryAfterSec} 秒后再试。` },
      {
        status: 429,
        headers: {
          "Cache-Control": "private, no-store",
          ...getAllowedCorsHeaders(request, "GET, PUT, OPTIONS"),
          "Retry-After": String(rl.retryAfterSec),
        },
      }
    );
  }

  let parsed: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return jsonWithCors(request, { error: "接口配置体积过大" }, 413);
    }
    parsed = JSON.parse(text);
  } catch {
    return jsonWithCors(request, { error: "请求体不是有效的 JSON" }, 400);
  }

  const bodyObj = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  const candidateStore =
    bodyObj.store && typeof bodyObj.store === "object" ? bodyObj.store : bodyObj;
  if (!Array.isArray((candidateStore as Record<string, unknown>).profiles)) {
    return jsonWithCors(request, { error: "缺少有效的 profiles 数组" }, 400);
  }

  const cleanStore = sanitizeAIProfilesStore(candidateStore);
  const result = await writeCloudAIProfilesStore(supabase, user.id, cleanStore);
  if (result.tableMissing) {
    return jsonWithCors(
      request,
      { error: "接口同步数据表尚未就绪", code: "TABLE_MISSING" },
      503
    );
  }
  if (result.error) {
    return jsonWithCors(request, { error: result.error }, 500);
  }

  return jsonWithCors(request, {
    ok: true,
    store: cleanStore,
    updatedAt: result.updatedAt,
  });
}
