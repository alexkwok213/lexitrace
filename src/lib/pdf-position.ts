import { isNonTextParagraph } from "./media-blocks";
import type { DocumentItem } from "./types";

// Existing PDF imports are stored as books, even when their subject category is AI.
export function isPdfPaper(doc: DocumentItem): boolean {
  const front = doc.paragraphs.slice(0, 25).map(p => p.slice(0, 200).replace(/^#+\s*/, ""));
  const abstract = front.some(p => /^(?:abstract\b|摘\s*要)/i.test(p));
  const references = doc.paragraphs.slice(-100).some(p =>
    /^(?:#+\s*)?(?:\d+\.?\s*)?(?:references\b|参考文献)/i.test(p)
  );
  const scholarly = /(?:\barxiv\b|\bdoi\b|学位论文|学术论文)/i.test([doc.title, ...front].join(" "));
  const intro = front.some(p => /^(?:\d+\.?\s*)?(?:introduction\b|引言|关键词|key\s*words\b)/i.test(p));
  return (abstract && (references || intro || scholarly)) || (scholarly && references);
}

export function sourcePage(doc: DocumentItem, index: number) {
  const exact = doc.meta?.pdfPages?.[index];
  if (exact) return exact;
  const chapter = doc.meta?.chapters?.filter(c => c.pageStart && c.paragraphIndex <= index).at(-1);
  return chapter?.pageStart ?? 1;
}

/**
 * Derives the highest known original PDF page number for a document from pdfPages or chapters.
 */
export function getPdfTotalPages(doc: DocumentItem): number {
  let maxPage = 0;
  const pages = doc.meta?.pdfPages;
  if (pages && pages.length > 0) {
    for (const p of pages) {
      if (typeof p === "number" && p > maxPage) maxPage = p;
    }
  }
  const chapters = doc.meta?.chapters;
  if (chapters && chapters.length > 0) {
    for (const c of chapters) {
      if (typeof c.pageEnd === "number" && c.pageEnd > maxPage) maxPage = c.pageEnd;
      if (typeof c.pageStart === "number" && c.pageStart > maxPage) maxPage = c.pageStart;
    }
  }
  return maxPage;
}

/**
 * Maps a 1-indexed original PDF page number to the closest paragraph index in the document.
 */
export function paragraphForPdfPage(doc: DocumentItem, targetPage: number): number | null {
  if (!Number.isFinite(targetPage) || targetPage < 1 || doc.paragraphs.length === 0) return null;
  const page = Math.floor(targetPage);

  const pages = doc.meta?.pdfPages;
  if (pages && pages.length > 0) {
    const exact = pages.findIndex((p) => p === page);
    if (exact >= 0) return exact;
    const next = pages.findIndex((p) => typeof p === "number" && p > page);
    if (next >= 0) return next;
    return Math.min(pages.length - 1, doc.paragraphs.length - 1);
  }

  const chapters = doc.meta?.chapters?.filter((c) => typeof c.pageStart === "number") || [];
  if (chapters.length > 0) {
    const hit = chapters.find(
      (c) => page >= (c.pageStart || 1) && page <= (c.pageEnd || c.pageStart || 1)
    );
    if (hit) return Math.min(hit.paragraphIndex, doc.paragraphs.length - 1);
    const before = chapters.filter((c) => (c.pageStart || 1) <= page).at(-1);
    if (before) return Math.min(before.paragraphIndex, doc.paragraphs.length - 1);
    return Math.min(chapters[0].paragraphIndex, doc.paragraphs.length - 1);
  }

  return null;
}

export interface DocParagraphHit {
  paragraphIndex: number;
  pdfPage?: number;
  snippet: string;
}

/**
 * Full-document in-reader search across ALL paragraphs (including paginated off-screen pages
 * of long PDF books where browser Cmd+F cannot reach).
 */
export function searchDocumentParagraphs(
  doc: DocumentItem,
  rawQuery: string,
  limit = 80
): DocParagraphHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q || doc.paragraphs.length === 0) return [];

  const isPdf = /^doc-(book|pdf)-/.test(doc.id) || Boolean(doc.meta?.pdfPages?.length);
  const hits: DocParagraphHit[] = [];

  for (let i = 0; i < doc.paragraphs.length && hits.length < limit; i++) {
    const para = doc.paragraphs[i];
    if (!para || isNonTextParagraph(para)) continue;
    const clean = para.replace(/^#{1,3}\s+/, "").replace(/\s+/g, " ").trim();
    const pos = clean.toLowerCase().indexOf(q);
    if (pos < 0) continue;

    const start = Math.max(0, pos - 38);
    const end = Math.min(clean.length, pos + q.length + 52);
    const snippet = `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;

    hits.push({
      paragraphIndex: i,
      ...(isPdf ? { pdfPage: sourcePage(doc, i) } : {}),
      snippet,
    });
  }

  return hits;
}

// PDF.js may split a single word across font runs. Compare without layout spaces,
// but always return offsets in the stored paragraph, shared by marks and lookups.
function compact(text: string) {
  const offsets: number[] = [];
  let value = "";
  for (let i = 0; i < text.length; i++) {
    if (/[\s\u00ad]/.test(text[i])) continue;
    if (text[i] === "-" && /[a-z]/i.test(text[i - 1] || "")) continue;
    const ch = text[i].normalize("NFKC").replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    value += ch;
    for (let j = 0; j < ch.length; j++) offsets.push(i);
  }
  return { value, offsets };
}

export type PdfPoint = { index: number; offset: number };

export function mapPdfText(doc: DocumentItem, page: number, raw: string) {
  const layer = compact(raw);
  const points: (PdfPoint | undefined)[] = [];
  const pages = doc.meta?.pdfPages;
  const chapters = doc.meta?.chapters?.filter(c => c.pageStart) ?? [];
  const first = chapters.filter(c => c.pageStart! <= page).at(-1)?.paragraphIndex ?? 0;
  const end = chapters.find(c => c.pageStart! > page)?.paragraphIndex ?? doc.paragraphs.length;
  // A repeated phrase in a footer or another column must not move the entire
  // page cursor. Resolve longer runs first when two passages claim a glyph.
  const lengths: number[] = [];
  const anchors = new Map<string, number[]>();
  for (let at = 0; at + 12 <= layer.value.length; at++) {
    const key = layer.value.slice(at, at + 12);
    const hits = anchors.get(key);
    if (hits) hits.push(at);
    else anchors.set(key, [at]);
  }
  for (let index = Math.max(0, first - 1); index < end; index++) {
    const para = doc.paragraphs[index];
    if (pages && (pages[index] > page || (pages[index + 1] ?? Infinity) < page)) continue;
    if (!para || para.startsWith("[图片]") || para.startsWith("[表格]")) continue;
    const prefix = para.match(/^#{1,3} /)?.[0].length ?? 0;
    const text = compact(para.slice(prefix));
    if (!text.value) continue;
    const continued = pages && pages[index] < page;
    if (continued && (text.value.length < 12 || layer.value.includes(text.value))) continue;
    const size = Math.min(12, text.value.length);
    for (let from = 0; from <= text.value.length - size;) {
      const key = text.value.slice(from, from + size);
      const starts = size < 12 ? [layer.value.indexOf(key)] : anchors.get(key);
      let best = 0, match = -1;
      for (const at of starts ?? []) {
        if (at < 0) continue;
        let n = size;
        while (from + n < text.value.length && text.value[from + n] === layer.value[at + n]) n++;
        if (n > best && !(lengths[at] >= n)) {
          best = n;
          match = at;
        }
      }
      for (let j = 0; j < best; j++) {
        if (lengths[match + j] >= best) continue;
        lengths[match + j] = best;
        points[layer.offsets[match + j]] = { index, offset: prefix + text.offsets[from + j] };
      }
      from += best || 1;
    }
  }
  return points;
}
