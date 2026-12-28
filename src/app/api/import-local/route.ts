import os from "os";
import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { guessMimeType, isSupportedImageFilename } from "@/lib/asset-storage";
import { extractImageRefsFromMarkdown, parseMarkdownDocument } from "@/lib/markdown";
import { isSafeImageSource } from "@/lib/media-blocks";
import { hasJsonContentType, isSameOriginRequest } from "@/lib/security";
import type { DocumentItem } from "@/lib/types";

import { isHostedDeployment } from "@/lib/deployment";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEFAULT_LOCAL_FOLDER =
  process.env.LEXITRACE_MD_DIR || path.join(os.homedir(), "Documents");

const MAX_SINGLE_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_INLINE_TOTAL_BYTES = 12 * 1024 * 1024;

function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

function safeDecode(str: string): string {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function makeImageMapResolver(
  mdRelPath: string,
  imageMap: Record<string, string>
): (rawSrc: string) => string | null {
  const byNorm = new Map<string, string>();
  const byLower = new Map<string, string>();
  const byBasename = new Map<string, string>();

  for (const [k, url] of Object.entries(imageMap)) {
    if (!isSafeImageSource(url)) continue;
    const norm = normalizeRelPath(k);
    byNorm.set(norm, url);
    byLower.set(norm.toLowerCase(), url);
    const base = path.posix.basename(norm).toLowerCase();
    if (!byBasename.has(base)) byBasename.set(base, url);
    const slashIdx = norm.indexOf("/");
    if (slashIdx > 0) {
      const stripped = norm.slice(slashIdx + 1);
      byNorm.set(stripped, url);
      byLower.set(stripped.toLowerCase(), url);
    }
  }

  const mdDir = path.posix.dirname(normalizeRelPath(mdRelPath));

  return (rawSrc: string) => {
    const trimmed = rawSrc.trim().replace(/^<|>$/g, "");
    if (isSafeImageSource(trimmed)) return trimmed;

    const cleanRef = safeDecode(trimmed.split(/[?#]/)[0]);
    const candidates: string[] = [];
    if (mdDir && mdDir !== ".") {
      candidates.push(normalizeRelPath(path.posix.join(mdDir, cleanRef)));
    }
    candidates.push(normalizeRelPath(cleanRef));

    for (const c of candidates) {
      const hit = byNorm.get(c) || byLower.get(c.toLowerCase());
      if (hit) return hit;
    }
    const base = path.posix.basename(cleanRef).toLowerCase();
    return byBasename.get(base) || null;
  };
}

interface MarkdownBundleItem {
  docId?: string;
  filename: string;
  relativePath?: string;
  markdownContent: string;
  imageMap?: Record<string, string>;
}

function createDocIdFactory(existingIds: Set<string>) {
  const used = new Set(existingIds);
  return (preferred?: string) => {
    const cleanPreferred = preferred && preferred !== "doc-md" ? preferred.slice(0, 80) : "";
    const base = cleanPreferred || `doc-md-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let candidate = base;
    let suffix = 1;
    while (used.has(candidate)) {
      candidate = `${base}-${suffix++}`;
    }
    used.add(candidate);
    return candidate;
  };
}

function bufferToInlineDataUrl(buffer: Buffer, filename: string): string | null {
  if (buffer.length === 0 || buffer.length > MAX_SINGLE_IMAGE_BYTES) return null;
  const mime = guessMimeType(filename);
  if (!mime.startsWith("image/")) return null;
  const dataUrl = `data:${mime};base64,${buffer.toString("base64")}`;
  return isSafeImageSource(dataUrl) ? dataUrl : null;
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "拒绝跨站请求" }, { status: 403 });
  }

  try {
    const now = new Date().toISOString();
    const contentType = request.headers.get("content-type") || "";

    // Multipart folder upload (pure parse + inline image embedding, no server state mutation)
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const rawFiles = form.getAll("files").filter((f): f is File => f instanceof File);
      const rawPaths = form.getAll("paths").map((p) => String(p));

      const mdFiles: { file: File; relPath: string }[] = [];
      const imgFiles: { file: File; relPath: string }[] = [];
      rawFiles.slice(0, 400).forEach((file, i) => {
        const relPath = normalizeRelPath(rawPaths[i] || file.name);
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
          mdFiles.push({ file, relPath });
        } else if (isSupportedImageFilename(file.name) || file.type.startsWith("image/")) {
          imgFiles.push({ file, relPath });
        }
      });

      if (mdFiles.length === 0) {
        return NextResponse.json({ error: "所选文件夹中未找到 .md 文件" }, { status: 400 });
      }

      const existingIds = new Set<string>();
      const nextDocId = createDocIdFactory(existingIds);
      const imported: DocumentItem[] = [];
      let uploadedImagesCount = 0;
      let inlineBytesTotal = 0;

      for (const mdItem of mdFiles) {
        const text = await mdItem.file.text();
        const docId = nextDocId();
        const refs = extractImageRefsFromMarkdown(text).slice(0, 30);
        const imageMap: Record<string, string> = {};
        const dataUrlByFilePath = new Map<string, string>();

        for (const ref of refs) {
          if (isSafeImageSource(ref)) continue;
          const cleanRef = safeDecode(ref.split(/[?#]/)[0]);
          const mdDir = path.posix.dirname(mdItem.relPath);
          const targetRel = normalizeRelPath(
            mdDir && mdDir !== "." ? path.posix.join(mdDir, cleanRef) : cleanRef
          );
          const targetBase = path.posix.basename(cleanRef).toLowerCase();
          const matchedImg =
            imgFiles.find((img) => img.relPath.toLowerCase() === targetRel.toLowerCase()) ||
            imgFiles.find((img) => path.posix.basename(img.relPath).toLowerCase() === targetBase);

          if (matchedImg) {
            let dataUrl = dataUrlByFilePath.get(matchedImg.relPath) || "";
            if (!dataUrl) {
              const buffer = Buffer.from(await matchedImg.file.arrayBuffer());
              dataUrl = bufferToInlineDataUrl(buffer, matchedImg.file.name) || "";
              if (dataUrl) {
                inlineBytesTotal += buffer.length;
                uploadedImagesCount++;
              }
              dataUrlByFilePath.set(matchedImg.relPath, dataUrl);
            }
            if (dataUrl && inlineBytesTotal <= MAX_INLINE_TOTAL_BYTES) {
              imageMap[matchedImg.relPath] = dataUrl;
            }
          }
        }

        const parsed = parseMarkdownDocument(text, mdItem.file.name, {
          resolveImageUrl: makeImageMapResolver(mdItem.relPath, imageMap),
        });
        if (parsed.paragraphs.length === 0) continue;

        imported.push({
          id: docId,
          title: parsed.title,
          subtitle: `导入自 ${mdItem.relPath}`,
          author: parsed.author || "Markdown 导入",
          sourceUrl: parsed.sourceUrl,
          kind: parsed.kind,
          status: "unread",
          bookmarked: false,
          tags: parsed.tags,
          summary: parsed.summary,
          paragraphs: parsed.paragraphs,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (imported.length === 0) {
        return NextResponse.json({ error: "未解析出有效的 Markdown 正文内容" }, { status: 400 });
      }

      return NextResponse.json({
        imported,
        importedCount: imported.length,
        uploadedImagesCount,
      });
    }

    if (!hasJsonContentType(request)) {
      return NextResponse.json({ error: "请使用 application/json" }, { status: 415 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      folderPath?: string;
      filename?: string;
      markdownContent?: string;
      imageMap?: Record<string, string>;
      docId?: string;
      bundle?: MarkdownBundleItem[];
      existingDocuments?: { id: string; title: string; subtitle?: string }[];
    };

    const existingDocs = Array.isArray(body.existingDocuments) ? body.existingDocuments : [];
    const nextDocId = createDocIdFactory(new Set(existingDocs.map((d) => d.id)));

    if (Array.isArray(body.bundle) && body.bundle.length > 0) {
      const imported: DocumentItem[] = [];
      for (const item of body.bundle.slice(0, 300)) {
        if (!item?.markdownContent?.trim()) continue;
        const relPath = item.relativePath || item.filename || "untitled.md";
        const parsed = parseMarkdownDocument(item.markdownContent.slice(0, 2_000_000), item.filename || "untitled.md", {
          resolveImageUrl: item.imageMap
            ? makeImageMapResolver(relPath, item.imageMap)
            : undefined,
        });
        if (parsed.paragraphs.length === 0) continue;

        imported.push({
          id: nextDocId(item.docId),
          title: parsed.title,
          subtitle: `导入自 ${relPath}`,
          author: parsed.author || "Markdown 导入",
          sourceUrl: parsed.sourceUrl,
          kind: parsed.kind,
          status: "unread",
          bookmarked: false,
          tags: parsed.tags,
          summary: parsed.summary,
          paragraphs: parsed.paragraphs,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (imported.length === 0) {
        return NextResponse.json({ error: "所选 Markdown 文件正文均为空" }, { status: 400 });
      }
      return NextResponse.json({ imported, importedCount: imported.length });
    }

    if (body.markdownContent) {
      const filename = (body.filename || "untitled.md").slice(0, 200);
      const parsed = parseMarkdownDocument(body.markdownContent.slice(0, 2_000_000), filename, {
        resolveImageUrl: body.imageMap
          ? makeImageMapResolver(filename, body.imageMap)
          : undefined,
      });
      if (parsed.paragraphs.length === 0) {
        return NextResponse.json({ error: "Markdown 文件正文为空" }, { status: 400 });
      }
      const newDoc: DocumentItem = {
        id: nextDocId(body.docId),
        title: parsed.title,
        subtitle: `导入自 ${filename}`,
        author: parsed.author || "本地 Markdown",
        sourceUrl: parsed.sourceUrl,
        kind: parsed.kind,
        status: "unread",
        bookmarked: false,
        tags: parsed.tags,
        summary: parsed.summary,
        paragraphs: parsed.paragraphs,
        createdAt: now,
        updatedAt: now,
      };
      return NextResponse.json({ imported: [newDoc] });
    }

    // Local server disk folder scan: local runtime only, returns parsed additions + updates (pure).
    if (isHostedDeployment()) {
      return NextResponse.json(
        {
          code: "LOCAL_FOLDER_UNAVAILABLE",
          error: "网页版无法直接读取电脑目录。请点击「上传文件夹」选择本地 Markdown 文件夹。",
        },
        { status: 400 }
      );
    }

    const targetDir = (body.folderPath || DEFAULT_LOCAL_FOLDER).trim();
    let rootResolved: string;
    try {
      const st = await fs.promises.stat(targetDir);
      if (!st.isDirectory()) {
        return NextResponse.json({ error: `找不到本地文件夹：${targetDir}` }, { status: 404 });
      }
      rootResolved = await fs.promises.realpath(targetDir);
    } catch {
      return NextResponse.json({ error: `找不到本地文件夹：${targetDir}` }, { status: 404 });
    }

    const rootEntries = await fs.promises.readdir(rootResolved, { withFileTypes: true });
    const files = rootEntries
      .filter(
        (e) =>
          !e.isSymbolicLink() &&
          e.isFile() &&
          e.name.toLowerCase().endsWith(".md") &&
          !e.name.startsWith(".")
      )
      .map((e) => e.name)
      .sort();

    const localImagesByBase = new Map<string, string>();
    const MAX_SCAN_ENTRIES = 2000;
    let scannedCount = 0;
    const scanImages = async (dir: string, depth: number) => {
      if (depth > 2 || scannedCount >= MAX_SCAN_ENTRIES) return;
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (scannedCount >= MAX_SCAN_ENTRIES) break;
        scannedCount++;
        if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await scanImages(full, depth + 1);
        } else if (entry.isFile() && isSupportedImageFilename(entry.name)) {
          const lowerBase = entry.name.toLowerCase();
          if (!localImagesByBase.has(lowerBase)) localImagesByBase.set(lowerBase, full);
        }
      }
    };
    await scanImages(rootResolved, 0);

    const imported: DocumentItem[] = [];
    const updated: DocumentItem[] = [];
    const skipped: string[] = [];
    let inlineBytesTotal = 0;

    for (const file of files.slice(0, 300)) {
      const fullPath = path.join(rootResolved, file);
      const raw = await fs.promises.readFile(fullPath, "utf-8");
      const preview = parseMarkdownDocument(raw, file);
      const existing = existingDocs.find(
        (d) =>
          d.subtitle === `本地文件：${file}` ||
          d.title.toLowerCase() === preview.title.toLowerCase()
      );

      const refs = extractImageRefsFromMarkdown(raw).slice(0, 40);
      const imageMap: Record<string, string> = {};
      for (const ref of refs) {
        if (isSafeImageSource(ref)) continue;
        const cleanRef = safeDecode(ref.split(/[?#]/)[0]);
        let candidate = path.resolve(rootResolved, cleanRef);
        const insideRoot = candidate.startsWith(rootResolved + path.sep);
        let candidateExists = false;
        if (insideRoot) {
          try {
            const lst = await fs.promises.lstat(candidate);
            candidateExists = !lst.isSymbolicLink() && lst.isFile();
          } catch {
            candidateExists = false;
          }
        }
        if (!candidateExists) {
          candidate = localImagesByBase.get(path.basename(cleanRef).toLowerCase()) || "";
        }
        if (candidate) {
          try {
            const lst = await fs.promises.lstat(candidate);
            if (!lst.isSymbolicLink() && lst.isFile()) {
              const buf = await fs.promises.readFile(candidate);
              const dataUrl = bufferToInlineDataUrl(buf, candidate);
              if (dataUrl && inlineBytesTotal + buf.length <= MAX_INLINE_TOTAL_BYTES) {
                inlineBytesTotal += buf.length;
                imageMap[normalizeRelPath(cleanRef)] = dataUrl;
              }
            }
          } catch {
            // Skip unreadable image, keep text.
          }
        }
      }

      const parsed = parseMarkdownDocument(raw, file, {
        resolveImageUrl: makeImageMapResolver(file, imageMap),
      });
      if (parsed.paragraphs.length === 0) continue;

      if (existing) {
        updated.push({
          id: existing.id,
          title: parsed.title,
          subtitle: `本地文件：${file}`,
          author: parsed.author || "本地 Markdown",
          sourceUrl: parsed.sourceUrl,
          kind: parsed.kind,
          status: "unread",
          bookmarked: false,
          tags: parsed.tags,
          summary: parsed.summary,
          paragraphs: parsed.paragraphs,
          createdAt: now,
          updatedAt: now,
        });
        skipped.push(file);
        continue;
      }

      imported.push({
        id: nextDocId(),
        title: parsed.title,
        subtitle: `本地文件：${file}`,
        author: parsed.author || "本地 Markdown",
        sourceUrl: parsed.sourceUrl,
        kind: parsed.kind,
        status: "unread",
        bookmarked: false,
        tags: parsed.tags,
        summary: parsed.summary,
        paragraphs: parsed.paragraphs,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Preserve per-document metadata (bookmark/status/createdAt) on updated files in frontend merge,
    // or fill from existingDocuments when present.
    return NextResponse.json({
      folderPath: targetDir,
      totalFound: files.length,
      importedCount: imported.length,
      updatedCount: updated.length,
      importedTitles: imported.map((d) => d.title),
      imported,
      updated,
      updatedIds: updated.map((d) => d.id),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "导入失败" },
      { status: 500 }
    );
  }
}
