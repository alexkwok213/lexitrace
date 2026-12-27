"use client";

import {
  extractPublishedDateFromParagraphs,
  parsePdfMetadataDate,
} from "./publish-date";
import {
  buildVisualLines,
  estimateBodyFontSize,
  findIllustrationRegions,
  reconstructRichPageBlocks,
  stripRepeatedRunningHeaders,
  detectTocOutline,
  type PdfOutlineEntry,
  type PdfPageBlock,
  type PdfRect,
  type PdfTextItem,
} from "./pdf-parser";

export interface FontMetricEntry {
  fontName: string;
  fontFamily: string;
  charCount: number;
  letterRatio: number;
  slope?: number;
  ink?: number;
}

/**
 * Pure data-driven font role classifier (no hardcoded font names, works for any PDF):
 * - Italic: vertical-stem slope significantly more negative than body baseline (>= 0.06 difference).
 * - Bold: stroke ink >= 1.15x body baseline, or average letter width ratio >= 1.065x baseline (bold italic also checks ink).
 */
export function buildFontRoleMap(entries: FontMetricEntry[]): Record<string, { bold: boolean; italic: boolean }> {
  const byFamily = new Map<string, FontMetricEntry[]>();
  for (const e of entries) {
    const fam = e.fontFamily === "sans-serif" ? "sans-serif" : e.fontFamily === "serif" ? "serif" : "other";
    const list = byFamily.get(fam) || [];
    list.push(e);
    byFamily.set(fam, list);
  }
  const roles: Record<string, { bold: boolean; italic: boolean }> = {};
  for (const [, list] of byFamily) {
    const sorted = [...list].sort((a, b) => b.charCount - a.charCount);
    const base = sorted[0];
    if (!base) continue;
    const baseSlope = typeof base.slope === "number" && Number.isFinite(base.slope) ? base.slope : 0;
    const baseInk = typeof base.ink === "number" && base.ink > 0 ? base.ink : 0;
    const baseRatio = base.letterRatio > 0 ? base.letterRatio : 0.45;
    for (const e of list) {
      const slope = typeof e.slope === "number" && Number.isFinite(e.slope) ? e.slope : baseSlope;
      const ink = typeof e.ink === "number" && e.ink > 0 ? e.ink : 0;
      const ratio = e.letterRatio > 0 ? e.letterRatio : baseRatio;
      const hasInk = baseInk > 0 && ink > 0;
      const italic = slope - baseSlope <= -0.06;
      const heavyInk = hasInk && ink >= baseInk * 1.15;
      const wideRatio = ratio >= baseRatio * 1.065;
      const bold = italic ? heavyInk : heavyInk || wideRatio;
      roles[e.fontName] = { bold, italic };
    }
  }
  return roles;
}

async function measureFontCanvasTraits(fontNames: string[]): Promise<Record<string, { slope: number; ink: number }>> {
  const out: Record<string, { slope: number; ink: number }> = {};
  if (typeof document === "undefined") return out;
  try {
    for (const fn of fontNames) {
      try { await document.fonts?.load(`40px "${fn}"`); } catch { /* ignore */ }
    }
    if (document.fonts?.ready) await document.fonts.ready;
    const sample = "l".repeat(60);
    for (const fn of fontNames) {
      const cv = document.createElement("canvas");
      cv.width = 1400;
      cv.height = 80;
      const ctx = cv.getContext("2d");
      if (!ctx) continue;
      ctx.fillStyle = "#000";
      ctx.textBaseline = "alphabetic";
      ctx.font = `40px "${fn}"`;
      ctx.fillText(sample, 10, 60);
      const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let n = 0, sx = 0, sy = 0, sxy = 0, syy = 0, ink = 0;
      for (let y = 20; y <= 55; y++) {
        for (let x = 0; x < cv.width; x++) {
          if (data[(y * cv.width + x) * 4 + 3] > 110) {
            n++; sx += x; sy += y; sxy += x * y; syy += y * y;
          }
        }
      }
      for (let i = 3; i < data.length; i += 4) if (data[i] > 110) ink++;
      const slope = n ? (n * sxy - sx * sy) / (n * syy - sy * sy) : 0;
      out[fn] = { slope, ink };
    }
  } catch {
    // Font pixel probing is best-effort; width ratio rules still work.
  }
  return out;
}

async function classifyPdfFontRoles(
  rawItemsByPage: PdfTextItem[][],
  bodySize: number
): Promise<Record<string, { bold: boolean; italic: boolean }>> {
  const stats = new Map<string, { charCount: number; fontFamily: string; wSum: number; nSum: number; bwSum: number; bnSum: number }>();
  for (const pageItems of rawItemsByPage) {
    for (const it of pageItems) {
      if (!it.str.trim()) continue;
      const h = it.height || bodySize;
      if (!stats.has(it.fontName || "")) {
        stats.set(it.fontName || "", { charCount: 0, fontFamily: it.fontFamily || "", wSum: 0, nSum: 0, bwSum: 0, bnSum: 0 });
      }
      const st = stats.get(it.fontName || "")!;
      st.charCount += it.str.length;
      if (!st.fontFamily && it.fontFamily) st.fontFamily = it.fontFamily;
      const len = it.str.length;
      const w = (it.width || 0) / Math.max(1, len);
      let letters = 0;
      for (const ch of it.str) if (/[a-zA-Z]/.test(ch)) letters++;
      st.wSum += w * letters;
      st.nSum += letters;
      if (Math.abs(h - bodySize) <= bodySize * 0.16) {
        st.bwSum += w * letters;
        st.bnSum += letters;
      }
    }
  }
  const fontNames = [...stats.keys()].filter(Boolean);
  const traits = await measureFontCanvasTraits(fontNames);
  const entries: FontMetricEntry[] = fontNames.map((fn) => {
    const st = stats.get(fn)!;
    const bw = st.bnSum >= 15 ? st.bwSum / st.bnSum : st.nSum > 0 ? st.wSum / st.nSum : 0;
    return {
      fontName: fn,
      fontFamily: st.fontFamily,
      charCount: st.charCount,
      letterRatio: bw,
      ...(traits[fn] || {}),
    };
  });
  return buildFontRoleMap(entries);
}

function canvasToBlobAsync(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

function blobToDataUrlAsync(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("blob read failed"));
    reader.readAsDataURL(blob);
  });
}

export interface ExtractPdfBrowserOptions {
  uploadIllustration?: (blob: Blob, key: string, pageNum: number) => Promise<string | null>;
  onIllustrationProgress?: (done: number, total: number) => void;
}

export interface ExtractedPdfBook {
  fontRoles?: Record<string, { bold: boolean; italic: boolean }>;
  bookTitle: string;
  author?: string;
  publishedAt?: string;
  totalPages: number;
  pageParagraphs: string[][];
  outline: PdfOutlineEntry[];
  /** Structured rich blocks per page (two-column order, headings, lists, image placeholders). */
  richPages?: PdfPageBlock[][];
  /** Map of image placeholder key (`pdfimg:<page>:<idx>`) -> compressed data URL. */
  imageUrls?: Record<string, string>;
  totalChars: number;
  likelyScanned: boolean;
}

type Matrix = [number, number, number, number, number, number];

function multiplyMatrix(m: Matrix, n: number[]): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/**
 * Collects bounding boxes (in PDF user-space points) of vector paths and raster image XObjects
 * from pdf.js operator list without rendering the page.
 */
async function collectGraphicBoxes(page: unknown, OPS: Record<string, number>): Promise<number[][]> {
  const p = page as { getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[][] }> };
  const ops = await p.getOperatorList();
  const stack: Matrix[] = [[1, 0, 0, 1, 0, 0]];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const boxes: number[][] = [];

  const pushLocalRect = (x0: number, y0: number, x1: number, y1: number) => {
    if (![x0, y0, x1, y1].every((v) => Number.isFinite(v))) return;
    const p1 = applyMatrix(ctm, x0, y0);
    const p2 = applyMatrix(ctm, x1, y1);
    boxes.push([Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]), Math.max(p1[0], p2[0]), Math.max(p1[1], p2[1])]);
  };

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] as unknown[];
    if (fn === OPS.save) {
      stack.push([...ctm] as Matrix);
      ctm = stack[stack.length - 1];
    } else if (fn === OPS.restore) {
      if (stack.length > 1) stack.pop();
      ctm = stack[stack.length - 1];
    } else if (fn === OPS.transform) {
      ctm = multiplyMatrix(ctm, args as number[]);
    } else if (fn === OPS.constructPath) {
      // pdf.js v5/v6 precomputes [minX, minY, maxX, maxY] in local path coordinates at args[2].
      const bbox = args?.[2] as ArrayLike<number> | undefined;
      if (bbox && typeof bbox.length === "number" && bbox.length >= 4) {
        pushLocalRect(bbox[0], bbox[1], bbox[2], bbox[3]);
      }
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintJpegXObject
    ) {
      // Images occupy a unit square transformed by the current CTM.
      pushLocalRect(0, 0, 1, 1);
    }
  }
  return boxes;
}

async function renderIllustrationDataUrls(
  pdf: { getPage: (n: number) => Promise<unknown> },
  richPages: PdfPageBlock[][],
  pageDims: Array<{ width: number; height: number }>,
  onProgress?: (fraction: number) => void,
  options?: ExtractPdfBrowserOptions
): Promise<Record<string, string>> {
  const byPage = new Map<number, PdfPageBlock[]>();
  for (const pageBlocks of richPages) {
    for (const b of pageBlocks) {
      if (b.kind === "image" && b.imageRect) {
        const list = byPage.get(b.page) || [];
        list.push(b);
        byPage.set(b.page, list);
      }
    }
  }

  const out: Record<string, string> = {};
  const pageNums = [...byPage.keys()].sort((a, b) => a - b);
  if (pageNums.length === 0) return out;

  const totalBlocks = [...byPage.values()].reduce((acc, arr) => acc + arr.length, 0);
  let completedBlocks = 0;
  const scale = 2;
  const maxWidth = 1200;
  const concurrency = Math.min(3, pageNums.length);

  const renderPageGroup = async (pageNum: number) => {
    const blocks = byPage.get(pageNum) || [];
    try {
      const page = (await pdf.getPage(pageNum)) as {
        getViewport: (opts: { scale: number }) => {
          width: number;
          height: number;
          transform: number[];
        };
        render: (opts: {
          canvasContext: CanvasRenderingContext2D;
          canvas: HTMLCanvasElement;
          viewport: unknown;
        }) => { promise: Promise<void> };
        cleanup?: () => void;
      };
      const viewport = page.getViewport({ scale });
      const fullCanvas = document.createElement("canvas");
      fullCanvas.width = Math.ceil(viewport.width);
      fullCanvas.height = Math.ceil(viewport.height);
      const fullCtx = fullCanvas.getContext("2d");
      if (!fullCtx) return;
      await page.render({ canvasContext: fullCtx, canvas: fullCanvas, viewport }).promise;

      // Crop and encode illustrations from this page concurrently (independent small canvases).
      await Promise.all(
        blocks.map(async (block) => {
          const r = block.imageRect as PdfRect;
          const vx = (x: number, y: number) => viewport.transform[0] * x + viewport.transform[2] * y + viewport.transform[4];
          const vy = (x: number, y: number) => viewport.transform[1] * x + viewport.transform[3] * y + viewport.transform[5];
          const xA = vx(r.x0, r.y0), yA = vy(r.x0, r.y0);
          const xB = vx(r.x1, r.y1), yB = vy(r.x1, r.y1);
          const sx = Math.max(0, Math.floor(Math.min(xA, xB)));
          const sy = Math.max(0, Math.floor(Math.min(yA, yB)));
          const ex = Math.min(fullCanvas.width, Math.ceil(Math.max(xA, xB)));
          const ey = Math.min(fullCanvas.height, Math.ceil(Math.max(yA, yB)));
          const sw = ex - sx, sh = ey - sy;
          if (sw >= 40 && sh >= 40) {
            const targetW = Math.min(maxWidth, sw);
            const targetH = Math.max(1, Math.round((sh * targetW) / sw));
            const sub = document.createElement("canvas");
            sub.width = targetW;
            sub.height = targetH;
            const ctx = sub.getContext("2d");
            if (ctx) {
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(0, 0, targetW, targetH);
              ctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, targetW, targetH);
              let blob = await canvasToBlobAsync(sub, "image/webp", 0.85);
              if (!blob || blob.type !== "image/webp") {
                blob = (await canvasToBlobAsync(sub, "image/jpeg", 0.88)) || blob;
              }
              if (blob && blob.size > 0 && blob.size < 900_000) {
                let finalUrl: string | null = null;
                if (options?.uploadIllustration) {
                  try {
                    finalUrl = await options.uploadIllustration(blob, block.text, pageNum);
                  } catch {
                    finalUrl = null;
                  }
                }
                if (!finalUrl) {
                  try { finalUrl = await blobToDataUrlAsync(blob); } catch { finalUrl = null; }
                }
                if (finalUrl) out[block.text] = finalUrl;
              }
            }
          }
          completedBlocks++;
          onProgress?.(completedBlocks / Math.max(1, totalBlocks));
          options?.onIllustrationProgress?.(completedBlocks, totalBlocks);
        })
      );
      page.cleanup?.();
    } catch {
      // Skip failed page render; paragraphs remain intact.
    }
  };

  // Simple worker pool over pages (different pages render concurrently; never render same PDFPageProxy twice at once).
  let nextIdx = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    while (nextIdx < pageNums.length) {
      const myIdx = nextIdx++;
      await renderPageGroup(pageNums[myIdx]);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function extractPdfInBrowser(
  file: File,
  onProgress?: (donePages: number, totalPages: number) => void,
  options?: ExtractPdfBrowserOptions
): Promise<ExtractedPdfBook> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  }

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(arrayBuffer),
    useSystemFonts: false,
  });

  try {
    return await extractPages(await loadingTask.promise, pdfjs.OPS, file, onProgress, options);
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }

}

async function extractPages(
  pdf: import("pdfjs-dist").PDFDocumentProxy,
  ops: typeof import("pdfjs-dist").OPS,
  file: File,
  onProgress?: (donePages: number, totalPages: number) => void,
  options?: ExtractPdfBrowserOptions
): Promise<ExtractedPdfBook> {
  const totalPages = pdf.numPages;

  let metaTitle = "";
  let metaAuthor = "";
  let metaCreationDate: string | undefined;
  try {
    const meta = await pdf.getMetadata();
    const info = (meta.info || {}) as Record<string, unknown>;
    if (typeof info.Title === "string" && info.Title.trim().length > 1) {
      metaTitle = info.Title.trim();
    }
    if (typeof info.Author === "string" && info.Author.trim().length > 1) {
      metaAuthor = info.Author.trim();
    }
    metaCreationDate = parsePdfMetadataDate(info.CreationDate) || parsePdfMetadataDate(info.ModDate);
  } catch {
    // ignore missing metadata
  }

  const fallbackTitle = file.name.replace(/\.pdf$/i, "").trim() || "Untitled PDF";
  const bookTitle =
    metaTitle && !/^microsoft word|^untitled/i.test(metaTitle) ? metaTitle : fallbackTitle;

  // 1. Extract native PDF bookmarks/outline if present.
  const nativeOutline: PdfOutlineEntry[] = [];
  try {
    const rawOutline = await pdf.getOutline();
    if (Array.isArray(rawOutline)) {
      for (const item of rawOutline) {
        if (!item?.title || !item.dest) continue;
        try {
          const dest =
            typeof item.dest === "string" ? await pdf.getDestination(item.dest) : item.dest;
          if (Array.isArray(dest) && dest[0]) {
            const pageIndex = await pdf.getPageIndex(dest[0]);
            nativeOutline.push({ title: item.title.trim(), pageNumber: pageIndex + 1 });
          }
        } catch {
          // ignore broken bookmark destination
        }
      }
    }
  } catch {
    // ignore missing outline
  }

  // 2. Extract raw positioned text + vector/raster bounding boxes per page (no full-page rendering).
  const rawItemsByPage: PdfTextItem[][] = [];
  const pathBoxesByPage: number[][][] = [];
  const pageDims: Array<{ width: number; height: number }> = [];
  const OPS = ops as unknown as Record<string, number>;

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    pageDims.push({ width: viewport.width, height: viewport.height });

    const textContent = await page.getTextContent();
    const items: PdfTextItem[] = [];
    for (const rawItem of textContent.items) {
      if (!("str" in rawItem)) continue;
      const tr = rawItem.transform as number[] | undefined;
      const x = tr ? tr[4] : 0;
      const y = tr ? tr[5] : 0;
      const height =
        typeof rawItem.height === "number" && rawItem.height > 0
          ? rawItem.height
          : tr
          ? Math.hypot(tr[2], tr[3]) || 11
          : 11;
      const styleInfo = (textContent.styles as Record<string, { fontFamily?: string }>)[rawItem.fontName];
      items.push({
        str: rawItem.str,
        x,
        y,
        height,
        width: typeof rawItem.width === "number" ? rawItem.width : undefined,
        fontFamily: styleInfo?.fontFamily || "",
        fontName: rawItem.fontName || "",
        hasEOL: Boolean(rawItem.hasEOL),
      });
    }

    let boxes: number[][] = [];
    try {
      boxes = await collectGraphicBoxes(page, OPS);
    } catch {
      boxes = [];
    }
    page.cleanup();
    rawItemsByPage.push(items);
    pathBoxesByPage.push(boxes);

    const textShare = nativeOutline.length < 2 ? 0.72 : 0.88;
    onProgress?.(Math.max(1, Math.round(pageNum * textShare)), totalPages);
  }

  // 3. Typography, two-column reading flow, headings and illustration region detection.
  const bodySize = estimateBodyFontSize(
    rawItemsByPage.map((items, idx) =>
      buildVisualLines(items, pageDims[idx].width, pageDims[idx].height)
    )
  );

  // Font weight / style classification (bold, italic, bold-italic) via real font metrics + canvas stem slant.
  const fontRoles = await classifyPdfFontRoles(rawItemsByPage, bodySize);
  for (const pageItems of rawItemsByPage) {
    for (const it of pageItems) {
      const role = fontRoles[it.fontName || ""];
      if (role) {
        it.bold = role.bold;
        it.italic = role.italic;
      }
    }
  }

  const richPages: PdfPageBlock[][] = rawItemsByPage.map((items, idx) => {
    const w = pageDims[idx].width;
    const h = pageDims[idx].height;
    const illustrations = findIllustrationRegions(items, pathBoxesByPage[idx], w, h);
    return reconstructRichPageBlocks({
      items,
      page: idx + 1,
      pageWidth: w,
      pageHeight: h,
      bodySize,
      illustrations,
    });
  });

  // 4. Chapter outline: native bookmarks first, otherwise verified printed TOC + display title match.
  let outline: PdfOutlineEntry[] = nativeOutline;
  const tocCheck = detectTocOutline(rawItemsByPage, richPages, totalPages);
  if (nativeOutline.length < 2 && tocCheck.outline.length >= 2) {
    outline = tocCheck.outline;
  }

  // Exclude printed TOC entries and cover titles from body text so they never pollute chapters.
  const pagesToExcludeFromBody =
    tocCheck.tocPageNumbers.length > 0
      ? tocCheck.tocPageNumbers
      : rawItemsByPage
          .slice(0, Math.min(15, totalPages))
          .map((its, idx) => ({
            page: idx + 1,
            isToc: its.some((it) => /^\s*(contents|table of contents|目录)\s*$/i.test(it.str)),
          }))
          .filter((x) => x.isToc)
          .map((x) => x.page);

  for (const p of pagesToExcludeFromBody) {
    for (const b of richPages[p - 1] || []) {
      if (b.kind !== "image") b.skipInBody = true;
    }
  }

  // 5. Render only artwork pages and crop illustrations into compact compressed data URLs.
  const imageUrls = await renderIllustrationDataUrls(pdf, richPages, pageDims, (fraction) => {
    const base = nativeOutline.length >= 2 ? 88 : 72;
    const span = 100 - base;
    onProgress?.(Math.min(totalPages, Math.round(((base + span * fraction) / 100) * totalPages)), totalPages);
  }, options);
  onProgress?.(totalPages, totalPages);

  // Legacy string paragraphs mirror (keeps non-structured consumers working).
  const rawPageStrings: string[][] = richPages.map((blocks) => {
    const arr: string[] = [];
    for (const b of blocks) {
      if (b.skipInBody || b.kind === "badge" || b.kind === "image") continue;
      if (b.kind === "title") arr.push(`## ${b.text}`);
      else if (b.kind === "heading") arr.push(`${b.level === 3 ? "### " : "## "}${b.text}`);
      else arr.push(b.text);
    }
    return arr;
  });
  const pageParagraphs = stripRepeatedRunningHeaders(rawPageStrings);
  let totalChars = 0;
  for (const pageList of richPages) {
    for (const b of pageList) {
      if (!b.skipInBody && b.kind !== "badge" && b.kind !== "image") totalChars += b.text.length;
    }
  }

  const avgCharsPerPage = totalPages > 0 ? totalChars / totalPages : 0;
  const likelyScanned = totalPages >= 2 && avgCharsPerPage < 30;

  const frontMatterParas = pageParagraphs.slice(0, 3).flat().slice(0, 30);
  const publishedAt =
    extractPublishedDateFromParagraphs(frontMatterParas, { mode: "pdf" }) ||
    metaCreationDate;

  return {
    bookTitle,
    author: metaAuthor || undefined,
    publishedAt,
    totalPages,
    pageParagraphs,
    outline,
    richPages,
    imageUrls,
    totalChars,
    likelyScanned,
    fontRoles,
  };
}
