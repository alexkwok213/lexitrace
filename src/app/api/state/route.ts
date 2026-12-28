import { NextResponse } from "next/server";
import {
  DEFAULT_AI_SETTINGS,
  EMPTY_LOCAL_SUMMARY,
  buildInitialKnowledgeState,
  getLocalDataSummary,
  readState,
  writeState,
} from "@/lib/store";
import { deleteDocumentAssets } from "@/lib/asset-storage";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { readCloudKnowledgeWithProfile, writeCloudKnowledge } from "@/lib/supabase/knowledge";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { hasJsonContentType, isSameOriginRequest } from "@/lib/security";
import type { KnowledgeState } from "@/lib/types";

import { isHostedDeployment } from "@/lib/deployment";
import { cleanIdList } from "@/lib/sync-tombstones";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const JSON_NO_STORE = { "Cache-Control": "private, no-store" };

// Serializes writes per user within a server instance so out-of-order responses never clobber newer saves.
const userWriteQueues = new Map<string, Promise<unknown>>();

function runSerializedUserWrite<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const previous = userWriteQueues.get(userId) || Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  userWriteQueues.set(userId, next);
  void next.catch(() => undefined).finally(() => {
    if (userWriteQueues.get(userId) === next) userWriteQueues.delete(userId);
  });
  return next;
}

function safeLocalSummary() {
  return isHostedDeployment() ? { ...EMPTY_LOCAL_SUMMARY } : getLocalDataSummary();
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const book = params.get("book");
  const configured = isSupabaseConfigured();

  if (configured) {
    try {
      const { supabase, user } = await getAuthenticatedUser(request, { skipUsernameLookup: true });
      if (supabase && user) {
        if (book) {
          const { data, error } = await supabase.from("documents").select("paragraphs")
            .eq("user_id", user.id).eq("id", book).single();
          if (error || !Array.isArray(data?.paragraphs)) throw new Error("读取正文失败");
          return NextResponse.json({ userId: user.id, paragraphs: data.paragraphs }, { headers: JSON_NO_STORE });
        }
        const { data: cloudData, profileUsername } = await readCloudKnowledgeWithProfile(
          supabase, user.id, params.get("catalog") === "1"
        );
        return NextResponse.json(
          {
            ...cloudData,
            settings: { ...DEFAULT_AI_SETTINGS },
            _meta: {
              storage: "supabase" as const,
              deltaVersion: 1,
              configured: true,
              durable: true,
              userEmail: user.email || null,
              username: profileUsername || user.username || null,
              userId: user.id,
              localSummary: safeLocalSummary(),
            },
          },
          { headers: JSON_NO_STORE }
        );
      }
    } catch {
      // Never fall back to seed/local data for a logged-in user: writing that back would overwrite cloud data.
      return NextResponse.json(
        {
          code: "CLOUD_READ_FAILED",
          error: "云端知识库读取失败，请稍后重试。你的本地数据未被修改。",
        },
        { status: 503, headers: JSON_NO_STORE }
      );
    }
  }

  if (book) return NextResponse.json({ error: "请重新登录" }, { status: 401 });

  // On hosted deployments without an authenticated Supabase session, persistence belongs in the visitor's browser.
  if (isHostedDeployment()) {
    const seed = buildInitialKnowledgeState();
    return NextResponse.json({
      ...seed,
      _meta: {
        storage: "browser" as const,
        configured,
        durable: true,
        persistenceTarget: "browser" as const,
        userEmail: null,
        username: null,
        localSummary: { ...EMPTY_LOCAL_SUMMARY },
      },
    }, { headers: JSON_NO_STORE });
  }

  const state = readState();
  return NextResponse.json({
    ...state,
    settings: { ...DEFAULT_AI_SETTINGS },
    _meta: {
      storage: "local" as const,
      configured,
      durable: true,
      userEmail: null,
      username: null,
      localSummary: safeLocalSummary(),
    },
  }, { headers: JSON_NO_STORE });
}

function validateStatePayload(value: unknown): value is KnowledgeState {
  const s = value as KnowledgeState | null;
  if (!s || typeof s !== "object") return false;
  if (!Array.isArray(s.documents) || s.documents.length > 5000) return false;
  for (const key of ["highlights", "vocabCards", "concepts", "cornellNotes", "lookupHistory"] as const) {
    if (s[key] !== undefined && !Array.isArray(s[key])) return false;
  }
  for (const doc of s.documents) {
    if (!doc || typeof doc.id !== "string" || !Array.isArray(doc.paragraphs)) return false;
  }
  return true;
}

export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "拒绝跨站写入请求" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ error: "请使用 application/json" }, { status: 415 });
  }
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 30 * 1024 * 1024) {
    return NextResponse.json({ error: "数据体积过大" }, { status: 413 });
  }

  try {
    const rawBody = (await request.json()) as
      | (KnowledgeState & { state?: KnowledgeState })
      | { state: KnowledgeState };
    const incoming: KnowledgeState =
      rawBody && "state" in rawBody && rawBody.state && typeof rawBody.state === "object"
        ? rawBody.state
        : (rawBody as KnowledgeState);

    if (!validateStatePayload(incoming)) {
      return NextResponse.json({ error: "状态数据格式不正确" }, { status: 400 });
    }

    // KnowledgeState.settings never carries API keys; profiles sync separately via /api/ai-profiles.
    const persistable: KnowledgeState = {
      documents: incoming.documents,
      highlights: incoming.highlights || [],
      vocabCards: incoming.vocabCards || [],
      concepts: incoming.concepts || [],
      cornellNotes: incoming.cornellNotes || [],
      chatsByDoc: incoming.chatsByDoc || {},
      lookupHistory: incoming.lookupHistory || [],
      readingProgress: incoming.readingProgress || {},
      customSkills: incoming.customSkills || [],
      settings: { ...DEFAULT_AI_SETTINGS },
    };

    const bodyExtra = rawBody as unknown as Record<string, unknown> | null;
    const deletions = {
      docIds: cleanIdList(bodyExtra?.removedDocIds),
      highlightIds: cleanIdList(bodyExtra?.removedHighlightIds),
      vocabCardIds: cleanIdList(bodyExtra?.removedVocabIds),
      conceptIds: cleanIdList(bodyExtra?.removedConceptIds),
      cornellNoteIds: cleanIdList(bodyExtra?.removedCornellNoteIds),
      lookupIds: cleanIdList(bodyExtra?.removedLookupIds),
      customSkillIds: cleanIdList(bodyExtra?.removedCustomSkillIds),
      clearedChatDocIds: cleanIdList(bodyExtra?.clearedChatDocIds),
    };

    const expectedUser = bodyExtra?.expectedUserId;
    const isDelta = bodyExtra?.deltaVersion === 1;
    if (isDelta && (typeof expectedUser !== "string" || !expectedUser)) {
      return NextResponse.json({ error: "增量同步缺少账号信息" }, { status: 400 });
    }
    if (isSupabaseConfigured()) {
      const { supabase, user } = await getAuthenticatedUser(request, { skipUsernameLookup: true });
      if (supabase && user) {
        if (expectedUser !== undefined && expectedUser !== user.id) {
          return NextResponse.json({ error: "登录账号已切换，请重新加载" }, { status: 409 });
        }
        const rl = checkRateLimit(`state-put:user:${user.id}`, { limit: 120, windowMs: 60 * 1000 });
        if (!rl.allowed) {
          return NextResponse.json(
            { error: `同步过于频繁，请 ${rl.retryAfterSec} 秒后再试。` },
            { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
          );
        }
        let order: Map<string, number> | undefined;
        if (isDelta) {
          const ids = bodyExtra?.documentOrder;
          if (!Array.isArray(ids) || ids.length > 5000 || !ids.every(id => typeof id === "string")) {
            return NextResponse.json({ error: "文档顺序无效" }, { status: 400 });
          }
          order = new Map(ids.map((id, i) => [id, i]));
        }
        const writeResult = await runSerializedUserWrite(user.id, () =>
          writeCloudKnowledge(supabase, user.id, persistable, deletions, order)
        );
        return NextResponse.json({
          ok: true,
          storage: "supabase",
          userId: user.id,
          durable: true,
          updatedAt: new Date().toISOString(),
          ignoredStaleDocIds: writeResult.ignoredStaleDocIds,
          tombstonedDocIds: writeResult.tombstonedDocIds,
        });
      }
    }

    // Guest saves happen entirely in IndexedDB. Never acknowledge a failed cloud save as local.
    if (isHostedDeployment() || expectedUser !== undefined) {
      return NextResponse.json({ error: "登录已失效，请重新登录后同步" }, { status: 401 });
    }

    const localRl = checkRateLimit(`state-put:ip:${clientIpFromRequest(request)}`, { limit: 120, windowMs: 60 * 1000 });
    if (!localRl.allowed) {
      return NextResponse.json(
        { error: `保存过于频繁，请 ${localRl.retryAfterSec} 秒后再试。` },
        { status: 429, headers: { "Retry-After": String(localRl.retryAfterSec) } }
      );
    }
    writeState(persistable);
    if (deletions.docIds.length > 0) {
      await deleteDocumentAssets({ docIds: deletions.docIds });
    }
    return NextResponse.json({
      ok: true,
      storage: "local",
      durable: true,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "保存失败，请稍后重试",
      },
      { status: 500 }
    );
  }
}
