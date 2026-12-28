import { NextResponse } from "next/server";
import { isSupportedImageFilename, parseDataUrl, saveAsset } from "@/lib/asset-storage";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";
import {
  getAllowedCorsHeaders,
  isExtensionOrSameOriginRequest,
} from "@/lib/security";

import { isHostedDeployment } from "@/lib/deployment";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_INLINE_IMAGE_BYTES = 6 * 1024 * 1024;

function jsonWithCors(request: Request, payload: unknown, status = 200) {
  return NextResponse.json(payload, { status, headers: getAllowedCorsHeaders(request) });
}

export async function OPTIONS(request: Request) {
  if (!isExtensionOrSameOriginRequest(request)) {
    return new NextResponse(null, { status: 403 });
  }
  return new NextResponse(null, { status: 204, headers: getAllowedCorsHeaders(request) });
}

/**
 * Validates an image and returns a renderable inline data URL.
 * Storing inline images inside document paragraphs means they persist and sync
 * through the existing RLS-protected `documents` table (or browser IndexedDB),
 * with no dependency on external buckets or server disk.
 */
export async function POST(request: Request) {
  if (!isExtensionOrSameOriginRequest(request)) {
    return jsonWithCors(request, { error: "请求来源不被允许" }, 403);
  }

  try {
    const auth = isSupabaseConfigured()
      ? await getAuthenticatedUser(request)
      : { supabase: null, user: null };

    if (isHostedDeployment() && !auth.user) {
      return jsonWithCors(request, { error: "请先登录后再上传云端图片", code: "AUTH_REQUIRED" }, 401);
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > 10 * 1024 * 1024) {
      return jsonWithCors(request, { error: "上传请求体积过大（上限 10 MB）" }, 413);
    }

    const rl = checkRateLimit(
      auth.user?.id ? `assets-upload:user:${auth.user.id}` : `assets-upload:ip:${clientIpFromRequest(request)}`,
      { limit: 60, windowMs: 5 * 60 * 1000 }
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `图片上传过于频繁，请 ${rl.retryAfterSec} 秒后再试。` },
        {
          status: 429,
          headers: { ...getAllowedCorsHeaders(request), "Retry-After": String(rl.retryAfterSec) },
        }
      );
    }

    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return jsonWithCors(request, { error: "缺少上传的图片文件" }, 400);
      }
      if (!isSupportedImageFilename(file.name) && !file.type.startsWith("image/")) {
        return jsonWithCors(request, { error: `不支持的文件类型：${file.name}` }, 400);
      }
      if (file.size > MAX_INLINE_IMAGE_BYTES) {
        return jsonWithCors(request, { error: "图片过大（上限 6 MB）" }, 413);
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const mime = file.type.startsWith("image/") ? file.type : "image/png";
      const wantPersist = form.get("persist") === "true" || form.get("persist") === "1";
      const docId = String(form.get("docId") || "general").slice(0, 120);
      if (wantPersist && (auth.supabase && auth.user || !isHostedDeployment())) {
        try {
          const saved = await saveAsset({
            buffer,
            filename: file.name || "illustration.webp",
            mimeType: mime,
            docId,
            supabase: getSupabaseAdminClient() || auth.supabase,
            userId: auth.user?.id || (isHostedDeployment() ? undefined : null),
          });
          return jsonWithCors(request, { ok: true, url: saved.url, storage: saved.storage });
        } catch (persistErr) {
          return jsonWithCors(request, {
            ok: true,
            url: `data:${mime};base64,${buffer.toString("base64")}`,
            storage: "inline",
            storageFallbackReason: persistErr instanceof Error ? persistErr.message.slice(0, 200) : "persist failed",
          });
        }
      }
      return jsonWithCors(request, {
        ok: true,
        url: `data:${mime};base64,${buffer.toString("base64")}`,
        storage: "inline",
      });
    }

    const body = (await request.json().catch(() => ({}))) as { dataUrl?: string; persist?: boolean; docId?: string };
    if (!body.dataUrl) {
      return jsonWithCors(request, { error: "缺少图片数据" }, 400);
    }
    const parsed = parseDataUrl(body.dataUrl);
    if (!parsed) {
      return jsonWithCors(request, { error: "无效的图片格式（支持 PNG / JPG / WebP / GIF / AVIF / SVG）" }, 400);
    }
    if (parsed.buffer.length > MAX_INLINE_IMAGE_BYTES) {
      return jsonWithCors(request, { error: "图片大小超过 6 MB 限制" }, 413);
    }
    const cleanBase64 = body.dataUrl.slice(body.dataUrl.indexOf(",") + 1).replace(/\s+/g, "");
    const cleanDataUrl = `data:${parsed.mimeType};base64,${cleanBase64}`;

    if (body.persist && (auth.supabase && auth.user || !isHostedDeployment())) {
      try {
        const saved = await saveAsset({
          buffer: parsed.buffer,
          filename: `image${parsed.ext}`,
          mimeType: parsed.mimeType,
          docId: (body.docId || "general").slice(0, 120),
          supabase: getSupabaseAdminClient() || auth.supabase,
          userId: auth.user?.id || (isHostedDeployment() ? undefined : null),
        });
        return jsonWithCors(request, { ok: true, url: saved.url, storage: saved.storage });
      } catch (persistErr) {
        return jsonWithCors(request, {
          ok: true,
          url: cleanDataUrl,
          storage: "inline",
          storageFallbackReason: persistErr instanceof Error ? persistErr.message.slice(0, 200) : "persist failed",
        });
      }
    }

    return jsonWithCors(request, {
      ok: true,
      url: cleanDataUrl,
      storage: "inline",
    });
  } catch (error) {
    return jsonWithCors(
      request,
      { error: error instanceof Error ? error.message : "图片上传失败" },
      500
    );
  }
}
