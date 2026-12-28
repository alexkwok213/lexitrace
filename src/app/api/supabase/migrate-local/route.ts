import { NextResponse } from "next/server";
import { DEFAULT_AI_SETTINGS, readRawLocalState } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { mergeLocalIntoCloud } from "@/lib/supabase/knowledge";
import { checkRateLimit } from "@/lib/rate-limit";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { hasJsonContentType, isSameOriginRequest } from "@/lib/security";
import type { KnowledgeState } from "@/lib/types";

import { isHostedDeployment } from "@/lib/deployment";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "拒绝跨站请求" }, { status: 403 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "未配置 Supabase" }, { status: 503 });
  }

  const { supabase, user } = await getAuthenticatedUser(request);
  if (!supabase || !user) {
    return NextResponse.json({ error: "请先登录账号" }, { status: 401 });
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > 30 * 1024 * 1024) {
    return NextResponse.json({ error: "迁移数据体积超过 30MB 上限" }, { status: 413 });
  }
  const rl = checkRateLimit(`migrate-local:user:${user.id}`, { limit: 5, windowMs: 5 * 60 * 1000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `迁移请求过于频繁，请 ${rl.retryAfterSec} 秒后再试。` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  try {
    let localState: KnowledgeState | null = null;
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("application/json") && hasJsonContentType(request)) {
      const body = (await request.json().catch(() => ({}))) as { localState?: KnowledgeState };
      if (body.localState && Array.isArray(body.localState.documents)) {
        localState = body.localState;
      }
    }
    if (!localState && !isHostedDeployment()) {
      localState = readRawLocalState();
    }
    if (!localState) {
      return NextResponse.json({ error: "没有可导入的本机数据" }, { status: 404 });
    }

    const { merged, added } = await mergeLocalIntoCloud(supabase, user.id, localState);
    const fullState: KnowledgeState = {
      ...merged,
      settings: { ...DEFAULT_AI_SETTINGS },
    };
    return NextResponse.json({
      ok: true,
      added,
      state: fullState,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "导入失败" },
      { status: 500 }
    );
  }
}
