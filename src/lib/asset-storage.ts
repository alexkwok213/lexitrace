import { isHostedDeployment } from "./deployment";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { SupabaseClient } from "@supabase/supabase-js";

export const ASSET_BUCKET = "lexitrace-assets";
const LOCAL_ASSETS_DIR = path.join(process.cwd(), "data", "assets");

const EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
};

const MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/avif": ".avif",
  "image/svg+xml": ".svg",
};

export function isSupportedImageFilename(filename: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  return Boolean(EXT_TO_MIME[ext]);
}

export function guessMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return EXT_TO_MIME[ext] || "application/octet-stream";
}

export function sanitizeSegment(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^_+|_+$/g, "")
    .slice(0, 120) || "asset";
}

export function sanitizeAssetFilename(filename: string, fallbackExt = ".png"): string {
  const base = path.basename(filename);
  const ext = path.extname(base).toLowerCase();
  const stem = base.slice(0, base.length - ext.length);
  const safeStem = sanitizeSegment(stem || "img");
  const safeExt = EXT_TO_MIME[ext] ? ext : fallbackExt;
  return `${safeStem}${safeExt}`;
}

export function parseDataUrl(dataUrl: string): { buffer: Buffer; mimeType: string; ext: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) return null;
  const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buffer.length === 0) return null;
  return { buffer, mimeType, ext };
}

export interface SaveAssetOptions {
  buffer: Buffer;
  filename: string;
  mimeType?: string;
  docId: string;
  supabase?: SupabaseClient | null;
  userId?: string | null;
}

export interface SavedAssetResult {
  url: string;
  storage: "supabase" | "local";
  objectPath: string;
}

export async function saveAsset(opts: SaveAssetOptions): Promise<SavedAssetResult> {
  const safeDocId = sanitizeSegment(opts.docId);
  const hash = crypto.createHash("sha1").update(opts.buffer).digest("hex").slice(0, 10);
  const cleanName = sanitizeAssetFilename(opts.filename);
  const uniqueName = `${hash}-${cleanName}`;
  const mimeType = opts.mimeType || guessMimeType(uniqueName);

  if (opts.supabase && opts.userId) {
    const safeUserId = sanitizeSegment(opts.userId);
    const objectPath = `${safeUserId}/${safeDocId}/${uniqueName}`;
    const { error } = await opts.supabase.storage
      .from(ASSET_BUCKET)
      .upload(objectPath, opts.buffer, {
        contentType: mimeType,
        upsert: true,
      });

    if (error) {
      throw new Error(
        `Supabase Storage 上传图片失败（请确认已执行 supabase/storage.sql 创建 ${ASSET_BUCKET} 存储桶）：${error.message}`
      );
    }

    return {
      url: `/api/assets/sb/${encodeURIComponent(safeUserId)}/${encodeURIComponent(
        safeDocId
      )}/${encodeURIComponent(uniqueName)}`,
      storage: "supabase",
      objectPath,
    };
  }

  if (isHostedDeployment()) throw new Error("托管站点不允许写入服务器本地文件");
  const targetDir = path.join(LOCAL_ASSETS_DIR, safeDocId);
  fs.mkdirSync(targetDir, { recursive: true });
  const fullPath = path.join(targetDir, uniqueName);
  fs.writeFileSync(fullPath, opts.buffer);

  return {
    url: `/api/assets/local/${encodeURIComponent(safeDocId)}/${encodeURIComponent(uniqueName)}`,
    storage: "local",
    objectPath: `${safeDocId}/${uniqueName}`,
  };
}

export function readLocalAsset(docId: string, filename: string): { buffer: Buffer; mimeType: string } | null {
  if (isHostedDeployment()) return null;
  const safeDocId = sanitizeSegment(docId);
  const safeFile = path.basename(filename);
  if (!safeDocId || !safeFile || safeFile !== filename) return null;

  const rootResolved = path.resolve(LOCAL_ASSETS_DIR);
  const fullResolved = path.resolve(LOCAL_ASSETS_DIR, safeDocId, safeFile);
  if (!fullResolved.startsWith(rootResolved + path.sep)) {
    return null;
  }

  if (!fs.existsSync(fullResolved) || !fs.statSync(fullResolved).isFile()) {
    return null;
  }

  return {
    buffer: fs.readFileSync(fullResolved),
    mimeType: guessMimeType(safeFile),
  };
}

/**
 * Best-effort cleanup of orphaned image/media assets when documents are deleted.
 * Never throws so document deletion cannot be blocked by storage permission or missing buckets.
 */
export async function deleteDocumentAssets(opts: {
  docIds: string[];
  supabase?: SupabaseClient | null;
  userId?: string | null;
}): Promise<void> {
  const uniqueDocIds = Array.from(new Set((opts.docIds || []).filter(Boolean)));
  if (uniqueDocIds.length === 0) return;

  if (opts.supabase && opts.userId) {
    const safeUserId = sanitizeSegment(opts.userId);
    await Promise.all(
      uniqueDocIds.map(async (docId) => {
        const prefix = `${safeUserId}/${sanitizeSegment(docId)}`;
        try {
          const { data, error } = await opts.supabase!.storage
            .from(ASSET_BUCKET)
            .list(prefix, { limit: 200 });
          if (error || !Array.isArray(data) || data.length === 0) return;
          const paths = data
            .map((item) => item?.name)
            .filter((name): name is string => Boolean(name && name !== ".emptyFolderPlaceholder"))
            .map((name) => `${prefix}/${name}`);
          if (paths.length > 0) {
            await opts.supabase!.storage.from(ASSET_BUCKET).remove(paths);
          }
        } catch {
          // best-effort cleanup
        }
      })
    );
    return;
  }

  if (isHostedDeployment()) return;
  const rootResolved = path.resolve(LOCAL_ASSETS_DIR);
  await Promise.all(
    uniqueDocIds.map(async (docId) => {
      const safeDocId = sanitizeSegment(docId);
      const dirPath = path.resolve(LOCAL_ASSETS_DIR, safeDocId);
      if (!dirPath.startsWith(rootResolved + path.sep)) return;
      try {
        await fs.promises.rm(dirPath, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    })
  );
}
