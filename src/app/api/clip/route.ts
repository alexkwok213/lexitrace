import { NextResponse } from "next/server";
import { parseDataUrl } from "@/lib/asset-storage";
import { CONTENT_CLEANUP_VERSION } from "@/lib/doc-cleanup";
import { parseMarkdownDocument } from "@/lib/markdown";
import { formatImageParagraph, isSafeImageSource } from "@/lib/media-blocks";
import {
  extractPublishedDateFromParagraphs,
  extractPublishedDateFromUrl,
} from "@/lib/publish-date";
import { countEnglishWordsInParagraphs } from "@/lib/reader-stats";
import { readState, writeState } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { writeCloudKnowledge } from "@/lib/supabase/knowledge";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";
import {
  getAllowedCorsHeaders,
  hasJsonContentType,
  isExtensionOrSameOriginRequest,
} from "@/lib/security";
import { findTrailingBoilerplateCutIndex } from "@/lib/web-tail-cleanup";
import type { DocumentItem } from "@/lib/types";

import { isHostedDeployment, siteOrigin } from "@/lib/deployment";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ClipBlock {
  type: "heading" | "paragraph" | "quote" | "code" | "list_item" | "image";
  level?: number;
  text?: string;
  url?: string;
  alt?: string;
  dataUrl?: string;
}

interface ClipRequestBody {
  docId?: string;
  title?: string;
  author?: string;
  sourceUrl?: string;
  summary?: string;
  tags?: string[];
  blocks?: ClipBlock[];
  markdownContent?: string;
}

function safeHttpHostname(raw?: string): { url?: string; hostname?: string } {
  if (!raw || !raw.trim()) return {};
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return {};
    return { url: u.toString(), hostname: u.hostname.replace(/^www\./, "") };
  } catch {
    return {};
  }
}

function jsonWithCors(request: Request, payload: unknown, status = 200) {
  return NextResponse.json(payload, { status, headers: getAllowedCorsHeaders(request) });
}

export async function OPTIONS(request: Request) {
  if (!isExtensionOrSameOriginRequest(request)) {
    return new NextResponse(null, { status: 403 });
  }
  return new NextResponse(null, { status: 204, headers: getAllowedCorsHeaders(request) });
}

export async function GET(request: Request) {
  if (!isExtensionOrSameOriginRequest(request)) {
    return jsonWithCors(request, { error: "请求来源不被允许" }, 403);
  }
  const configured = isSupabaseConfigured();
  const auth = configured
    ? await getAuthenticatedUser(request)
    : { supabase: null, user: null };
  const isCloud = Boolean(auth.supabase && auth.user);
  const hosted = isHostedDeployment();

  return jsonWithCors(request, {
    ok: true,
    configured,
    authenticated: isCloud,
    userEmail: auth.user?.email || null,
    storage: isCloud ? "supabase" : hosted ? "browser" : "local",
    requiresLogin: hosted && !isCloud,
  });
}

export async function POST(request: Request) {
  if (!isExtensionOrSameOriginRequest(request)) {
    return jsonWithCors(request, { error: "请求来源不被允许" }, 403);
  }
  if (!hasJsonContentType(request)) {
    return jsonWithCors(request, { error: "请使用 application/json" }, 415);
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > 20 * 1024 * 1024) {
    return jsonWithCors(
      request,
      { error: "剪藏内容体积超过 20MB 上限，请关闭「转存图片」后重试。" },
      413
    );
  }

  try {
    const configured = isSupabaseConfigured();
    const auth = configured
      ? await getAuthenticatedUser(request)
      : { supabase: null, user: null };
    const isCloud = Boolean(auth.supabase && auth.user);
    const hosted = isHostedDeployment();

    if (hosted && !isCloud) {
      return jsonWithCors(
        request,
        {
          error: "云端剪藏需要先登录账号。请在插件弹窗中登录，或在网页版登录后重试。",
          code: "AUTH_REQUIRED",
        },
        401
      );
    }

    const rl = checkRateLimit(
      auth.user?.id ? `clip:user:${auth.user.id}` : `clip:ip:${clientIpFromRequest(request)}`,
      { limit: 30, windowMs: 5 * 60 * 1000 }
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `剪藏请求过于频繁，请 ${rl.retryAfterSec} 秒后再试。` },
        {
          status: 429,
          headers: {
            ...getAllowedCorsHeaders(request),
            "Retry-After": String(rl.retryAfterSec),
          },
        }
      );
    }

    const body = (await request.json().catch(() => ({}))) as ClipRequestBody;
    const rawId = String(body.docId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
    const docId = rawId || `doc-clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();

    let title = (body.title || "").trim().slice(0, 300);
    let author = (body.author || "").trim().slice(0, 200);
    const safeSource = safeHttpHostname(body.sourceUrl);
    const sourceUrl = safeSource.url;
    let summary = (body.summary || "").trim().slice(0, 1000) || undefined;
    let tags = Array.isArray(body.tags)
      ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
      : [];
    const paragraphs: string[] = [];
    let imageCount = 0;
    let inlineBytesTotal = 0;

    if (Array.isArray(body.blocks) && body.blocks.length > 0) {
      for (const block of body.blocks.slice(0, 800)) {
        if (!block || !block.type) continue;

        if (block.type === "image") {
          let finalUrl = (block.url || "").trim();
          let parsedBytes: number | null = null;
          if (block.dataUrl) {
            const parsed = parseDataUrl(block.dataUrl);
            if (parsed && parsed.buffer.length <= 6 * 1024 * 1024) {
              parsedBytes = parsed.buffer.length;
              finalUrl = `data:${parsed.mimeType};base64,${block.dataUrl
                .slice(block.dataUrl.indexOf(",") + 1)
                .replace(/\s+/g, "")}`;
            }
          }
          if (finalUrl && isSafeImageSource(finalUrl)) {
            if (finalUrl.startsWith("data:image/")) {
              inlineBytesTotal +=
                parsedBytes ?? Math.round((finalUrl.length - finalUrl.indexOf(",") - 1) * 0.75);
            }
            if (inlineBytesTotal > 12 * 1024 * 1024) {
              return jsonWithCors(
                request,
                { error: "图片总体积超过 12MB 上限。请在插件中关闭「转存图片」后重试。" },
                413
              );
            }
            paragraphs.push(formatImageParagraph(finalUrl, block.alt || ""));
            imageCount++;
          }
          continue;
        }

        const text = (block.text || "").replace(/\s+/g, " ").trim().slice(0, 12000);
        if (!text) continue;

        if (block.type === "heading") {
          const level = Math.min(3, Math.max(1, block.level || 2));
          paragraphs.push(`${"#".repeat(level)} ${text}`);
        } else if (block.type === "quote") {
          paragraphs.push(`> ${text}`);
        } else if (block.type === "code") {
          paragraphs.push(`[代码块]\n${text}`);
        } else if (block.type === "list_item") {
          paragraphs.push(`• ${text}`);
        } else if (text.length >= 4) {
          paragraphs.push(text);
        }
      }
    } else if (body.markdownContent?.trim()) {
      const parsed = parseMarkdownDocument(
        body.markdownContent.slice(0, 500_000),
        title || "web-clip.md"
      );
      if (!title) title = parsed.title;
      if (!author && parsed.author) author = parsed.author;
      if (!summary && parsed.summary) summary = parsed.summary;
      if (tags.length === 0) tags = parsed.tags;
      paragraphs.push(...parsed.paragraphs.filter(isSafeParagraphOrBlock).slice(0, 600));
      imageCount = paragraphs.filter((p) => p.startsWith("[图片]\n")).length;
    }

    if (!title && safeSource.hostname) title = safeSource.hostname;
    if (!title) title = "网页剪藏";

    const tailCut = findTrailingBoilerplateCutIndex(paragraphs);
    const cleanedParagraphs = tailCut < paragraphs.length ? paragraphs.slice(0, tailCut) : paragraphs;
    imageCount = cleanedParagraphs.filter((p) => p.startsWith("[图片]\n")).length;

    if (cleanedParagraphs.length === 0) {
      return jsonWithCors(
        request,
        { error: "未提取到有效正文段落，请确认当前页面包含可读文章内容" },
        400
      );
    }

    const publishedAt =
      extractPublishedDateFromParagraphs(cleanedParagraphs, { mode: "web" }) ||
      extractPublishedDateFromUrl(sourceUrl);

    if (!author) author = safeSource.hostname || "网页剪藏";
    if (tags.length === 0) tags = ["网页剪藏"];

    const newDoc: DocumentItem = {
      id: docId,
      title,
      subtitle: safeSource.hostname ? `剪藏自 ${safeSource.hostname}` : "网页剪藏",
      author: author || "网页剪藏",
      sourceUrl,
      kind: "article",
      status: "unread",
      bookmarked: false,
      tags,
      summary,
      paragraphs: cleanedParagraphs,
      meta: {
        contentType: "article",
        paragraphCount: cleanedParagraphs.length,
        wordCount: countEnglishWordsInParagraphs(cleanedParagraphs),
        publishedAt,
        cleanupVersion: CONTENT_CLEANUP_VERSION,
      },
      createdAt: now,
      updatedAt: now,
    };

    if (isCloud && auth.supabase && auth.user) {
      await writeCloudKnowledge(auth.supabase, auth.user.id, {
        documents: [newDoc], highlights: [], vocabCards: [], concepts: [], cornellNotes: [],
        chatsByDoc: {}, lookupHistory: [], readingProgress: {}, customSkills: [],
      });
    } else {
      const state = readState();
      writeState({ ...state, documents: [newDoc, ...state.documents.filter(d => d.id !== docId)] });
    }

    const origin = siteOrigin(request);
    return jsonWithCors(request, {
      ok: true,
      docId: newDoc.id,
      title: newDoc.title,
      paragraphCount: newDoc.paragraphs.length,
      imageCount,
      storage: isCloud ? "supabase" : "local",
      openUrl: `${origin}/app?doc=${encodeURIComponent(newDoc.id)}`,
    });
  } catch (error) {
    return jsonWithCors(
      request,
      { error: error instanceof Error ? error.message : "剪藏保存失败" },
      500
    );
  }
}

function isSafeParagraphOrBlock(p: string): boolean {
  if (!p.startsWith("[图片]\n")) return true;
  const url = p.slice("[图片]\n".length).split("\n")[0]?.trim();
  return Boolean(url && isSafeImageSource(url));
}
