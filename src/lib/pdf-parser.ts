import { formatImageParagraph, formatTablePlaceholder } from "./media-blocks";
import type { InlineStyleSpan, PdfParagraphExtra, TableData } from "./types";

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  height: number;
  width?: number;
  fontFamily?: string;
  fontName?: string;
  hasEOL?: boolean;
  bold?: boolean;
  italic?: boolean;
}

export interface PdfOutlineEntry {
  title: string;
  /** 1-indexed page number */
  pageNumber: number;
}

export interface PdfChapterDraft {
  id: string;
  title: string;
  startPage: number;
  endPage: number;
  paragraphs: string[];
  wordCount: number;
  /** Per-paragraph rich metadata aligned by exact index with paragraphs[]. */
  paragraphExtras?: Array<PdfParagraphExtra | undefined>;
}

export type PdfSplitMode = "auto" | "outline" | "chunks" | "single";

export interface PdfRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface RichVisualLine {
  y: number;
  height: number;
  text: string;
  x0: number;
  x1: number;
  fontFamily: string;
  /** Bold/italic character ranges relative to this line's `text`. */
  runs?: InlineStyleSpan[];
}

export type PdfBlockKind = "title" | "heading" | "paragraph" | "bullet" | "image" | "badge" | "table";

export interface PdfPageBlock {
  kind: PdfBlockKind;
  text: string;
  level?: 1 | 2 | 3;
  page: number;
  imageRect?: PdfRect;
  endsLineFilled?: boolean;
  endsSentence?: boolean;
  skipInBody?: boolean;
  runs?: InlineStyleSpan[];
  card?: boolean;
  tableData?: TableData;
}

interface LineItem {
  str: string;
  x: number;
  x1: number;
  y: number;
  height: number;
  fontFamily: string;
  bold?: boolean;
  italic?: boolean;
  hadLigature?: boolean;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function isPageNumberNoise(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (/^[-–—•\s]*\d{1,4}[-–—•\s]*$/.test(t)) return true;
  if (/^page\s+\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(t)) return true;
  if (/^第\s*\d+\s*页$/.test(t)) return true;
  return false;
}


type CharStyle = { bold?: boolean; italic?: boolean } | undefined;

function stylesToRuns(text: string, styles: CharStyle[]): InlineStyleSpan[] {
  const raw: InlineStyleSpan[] = [];
  let cur: InlineStyleSpan | null = null;
  for (let i = 0; i < text.length; i++) {
    const st = styles[i] || {};
    const b = Boolean(st.bold);
    const it = Boolean(st.italic);
    if (!b && !it) {
      if (cur) { raw.push(cur); cur = null; }
      continue;
    }
    if (cur && Boolean(cur.bold) === b && Boolean(cur.italic) === it && cur.end === i) {
      cur.end = i + 1;
    } else {
      if (cur) raw.push(cur);
      cur = { start: i, end: i + 1, ...(b ? { bold: true } : {}), ...(it ? { italic: true } : {}) };
    }
  }
  if (cur) raw.push(cur);
  // Trim leading/trailing whitespace inside each span so spaces aren't bolded, and drop tiny noise
  const trimmed: InlineStyleSpan[] = [];
  for (const r of raw) {
    let a = r.start;
    let b = r.end;
    while (a < b && /\s/.test(text[a])) a++;
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (b - a >= 1) {
      const prev = trimmed[trimmed.length - 1];
      if (prev && prev.end >= a && Boolean(prev.bold) === Boolean(r.bold) && Boolean(prev.italic) === Boolean(r.italic)) {
        prev.end = Math.max(prev.end, b);
      } else {
        trimmed.push({ start: a, end: b, ...(r.bold ? { bold: true } : {}), ...(r.italic ? { italic: true } : {}) });
      }
    }
  }
  return trimmed;
}

function extractTextAndStylesFromRuns(text: string, runs?: InlineStyleSpan[]): CharStyle[] {
  const arr: CharStyle[] = new Array(text.length).fill(undefined);
  if (!runs) return arr;
  for (const r of runs) {
    const a = Math.max(0, Math.min(text.length, r.start));
    const b = Math.max(a, Math.min(text.length, r.end));
    for (let i = a; i < b; i++) {
      arr[i] = { ...(r.bold ? { bold: true } : {}), ...(r.italic ? { italic: true } : {}) };
    }
  }
  return arr;
}

/** Collapse whitespace identically to .replace(/\s+/g, " ").trim() while keeping per-char styles aligned. */
function collapseStyledWhitespace(raw: string, rawStyles: CharStyle[]): { text: string; runs: InlineStyleSpan[] } {
  let out = "";
  const outStyles: CharStyle[] = [];
  let inWs = false;
  let lastNonWsStart = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (/\s/.test(ch)) {
      if (!inWs && out.length > 0) {
        out += " ";
        outStyles.push(rawStyles[i]);
        inWs = true;
      }
    } else {
      out += ch;
      outStyles.push(rawStyles[i]);
      if (inWs) lastNonWsStart = out.length - 1;
      inWs = false;
    }
  }
  // Handle leading whitespace removal: if raw started with whitespace, out starts with non-ws already.
  // Handle trailing space removal: if last char is space, drop it.
  if (out.endsWith(" ")) {
    out = out.slice(0, -1);
    outStyles.pop();
  }
  // Drop spurious single spaces between CJK characters / CJK punctuation (e.g. "福尔摩斯先 生", "在印度， 在我")
  // while keeping per-character styles 1:1 aligned.
  const cjkOrPunct = /[\u4e00-\u9fff，。！？；：、（）《》“”‘’]/;
  if (out.includes(" ") && /[\u4e00-\u9fff]/.test(out)) {
    let compactOut = "";
    const compactStyles: CharStyle[] = [];
    for (let k = 0; k < out.length; k++) {
      if (
        out[k] === " " &&
        k > 0 &&
        k + 1 < out.length &&
        cjkOrPunct.test(out[k - 1]) &&
        cjkOrPunct.test(out[k + 1])
      ) {
        continue;
      }
      compactOut += out[k];
      compactStyles.push(outStyles[k]);
    }
    out = compactOut;
    outStyles.length = 0;
    outStyles.push(...compactStyles);
  }
  void lastNonWsStart;
  // Typographic double quotes: decide open vs close per-character from surrounding context
  // (robust even when source PDF mixes straight opening and curly closing quotes). 1:1 char length, indices unchanged.
  out = out.replace(/"/g, (m, offset: number, full: string) => {
    const before = offset > 0 ? full[offset - 1] : " ";
    const after = offset + 1 < full.length ? full[offset + 1] : " ";
    if (!/\s/.test(after) && (/\s/.test(before) || /[(\[{“‘—–-]/.test(before))) return "“";
    if (!/\s/.test(before)) return "”";
    return m;
  });
  return { text: out, runs: stylesToRuns(out, outStyles) };
}

/**
 * Joins visual lines with exact same text result as sequential joinWrappedLine(prev, next),
 * carrying bold/italic character spans along so indices stay 100% aligned.
 */
function endsWithOpenQuote(text: string): boolean {
  if (/[(\[{“‘]$/.test(text)) return true;
  if (text.endsWith('"')) {
    const prev = text.length >= 2 ? text[text.length - 2] : "";
    if (prev && !/[\s(\[{“‘]/.test(prev)) return false; // preceded by letter/digit/punct => closing quote
    return true;
  }
  return false;
}

export function joinPartsWithRuns(parts: Array<{ text: string; runs?: InlineStyleSpan[] }>): { text: string; runs: InlineStyleSpan[] } {
  let curText = "";
  let curStyles: CharStyle[] = [];
  for (const part of parts) {
    const nextText = part.text || "";
    if (!nextText.trim() && !curText) continue;
    const nextStyles = extractTextAndStylesFromRuns(nextText, part.runs);
    if (!curText) {
      const bEnd = nextText.length - nextText.trimStart().length;
      curText = nextText.slice(bEnd);
      curStyles = nextStyles.slice(bEnd);
      continue;
    }
    // trimEnd cur, trimStart next
    let aEnd = curText.length;
    while (aEnd > 0 && /\s/.test(curText[aEnd - 1])) aEnd--;
    curText = curText.slice(0, aEnd);
    curStyles = curStyles.slice(0, aEnd);
    let bStart = 0;
    while (bStart < nextText.length && /\s/.test(nextText[bStart])) bStart++;
    const b = nextText.slice(bStart);
    const bStyles = nextStyles.slice(bStart);
    if (!curText) {
      curText = b;
      curStyles = bStyles;
      continue;
    }
    if (!b) continue;
    let sep: string = " ";
    let dropHyphen = false;
    if (/[a-zA-Z]{2,}-$/.test(curText) && /^[a-z]{2,}/.test(b)) {
      dropHyphen = true;
      sep = "";
    } else if (/[\u4e00-\u9fff，。！？；：、”]$/.test(curText) && /^[\u4e00-\u9fff“]/.test(b)) {
      sep = "";
    } else if (/^[,.;:!?)\]}%”’]/.test(b) || endsWithOpenQuote(curText)) {
      sep = "";
    }
    if (dropHyphen) {
      curText = curText.slice(0, -1);
      curStyles = curStyles.slice(0, -1);
    }
    const sepStyles: CharStyle[] = sep ? [curStyles[curStyles.length - 1]] : [];
    curText = curText + sep + b;
    curStyles = curStyles.concat(sepStyles, bStyles);
  }
  return collapseStyledWhitespace(curText, curStyles);
}

function joinWrappedLine(prev: string, next: string): string {
  const a = prev.trimEnd();
  const b = next.trimStart();
  if (!a) return b;
  if (!b) return a;
  // Rejoin English hyphenated words split across lines (e.g. "architec-" + "tural")
  if (/[a-zA-Z]{2,}-$/.test(a) && /^[a-z]{2,}/.test(b)) {
    return a.slice(0, -1) + b;
  }
  // Avoid extra space between CJK characters or around punctuation
  if (/[\u4e00-\u9fff]$/.test(a) && /^[\u4e00-\u9fff]/.test(b)) {
    return a + b;
  }
  if (/^[,.;:!?)\]}%”’]/.test(b) || endsWithOpenQuote(a)) {
    return a + b;
  }
  return `${a} ${b}`;
}

function normalizeTextForCompare(s: string): string {
  return s
    .replace(/^#{1,3}\s+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}

function titlesMatch(a: string, b: string): boolean {
  const na = normalizeTextForCompare(a);
  const nb = normalizeTextForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const minLen = Math.min(na.length, nb.length);
  return minLen >= 6 && (na.includes(nb) || nb.includes(na));
}

function itemWidth(it: PdfTextItem): number {
  if (typeof it.width === "number" && it.width > 0) return it.width;
  return it.str.length * (it.height > 0 ? it.height : 11) * 0.48;
}

function isBulletStart(text: string): boolean {
  return /^[•●◦▪▫‣]/.test(text.trim());
}

function isChapterBadgeText(text: string): boolean {
  return /^(chapter|part|section)\s+\d{1,2}$/i.test(text.trim()) || /^第[一二三四五六七八九十百\d]{1,4}[章节篇]$/.test(text.trim());
}

/**
 * Rebuilds visual lines from raw PDF text items without merging distant columns
 * that happen to sit at the same y coordinate.
 */
export function buildVisualLines(
  items: PdfTextItem[],
  pageWidth = 0,
  pageHeight = 0
): RichVisualLine[] {
  const cleaned = items
    .map((it) => {
      const h = it.height > 0 ? it.height : 11;
      const w = itemWidth({ ...it, height: h });
      return {
        str: it.str.replace(/\u00a0/g, " ").replace(/[\u2f00-\u2fd5\ufb00-\ufb06]/g, c => c.normalize("NFKC")),
        x: it.x,
        x1: it.x + w,
        y: it.y,
        height: h,
        fontFamily: it.fontFamily || "",
        bold: Boolean(it.bold),
        italic: Boolean(it.italic),
        hadLigature: /[\ufb00-\ufb06]/.test(it.str),
      };
    })
    .filter((it) => it.str.trim().length > 0)
    .filter((it) => {
      const t = it.str.trim();
      if (isPageNumberNoise(t)) {
        // Pure page-number-like strings on the outer top/bottom bands are folios.
        // When pageHeight is unknown (legacy callers), filter them as before.
        if (pageHeight <= 0) return false;
        if (it.y < pageHeight * 0.11 || it.y > pageHeight * 0.91) return false;
      }
      return true;
    });

  if (cleaned.length === 0) return [];

  const medianHeight = median(cleaned.map((i) => i.height)) || 11;
  const lineTolerance = Math.max(2.2, medianHeight * 0.35);

  const sorted = [...cleaned].sort((a, b) => {
    if (Math.abs(a.y - b.y) > lineTolerance) return b.y - a.y;
    return a.x - b.x;
  });

  const rawGroups: LineItem[][] = [];
  for (const item of sorted) {
    const lastGroup = rawGroups[rawGroups.length - 1];
    if (lastGroup) {
      const groupY = lastGroup.reduce((s, x) => s + x.y, 0) / lastGroup.length;
      if (Math.abs(groupY - item.y) <= lineTolerance) {
        lastGroup.push(item);
        continue;
      }
    }
    rawGroups.push([item]);
  }

  const lines: RichVisualLine[] = [];
  for (const group of rawGroups) {
    group.sort((a, b) => a.x - b.x);
    let curItems: LineItem[] = [];
    let curX1 = 0;

    const flushGroup = () => {
      if (curItems.length === 0) return;
      // Join raw item texts using joinWrappedLine semantics with per-character styles tracked in parallel.
      let rawStr = "";
      let rawStyles: CharStyle[] = [];
      let prevItemX1: number | null = null;
      let prevHadLigature = false;
      for (const item of curItems) {
        const physicalGap = prevItemX1 !== null ? item.x - prevItemX1 : 0;
        const itemStyles: CharStyle[] = new Array(item.str.length).fill(undefined).map(() => ({ ...(item.bold ? { bold: true } : {}), ...(item.italic ? { italic: true } : {}) }));
        // Recompute exact appended characters by aligning `joined` against rawStr + item.str deterministically.
        // Simpler exact method: simulate trimEnd/trimStart on cur arrays:
        const explicitSpace = /\s$/.test(rawStr) || /^\s/.test(item.str);
        let endA = rawStr.length;
        while (endA > 0 && /\s/.test(rawStr[endA - 1])) endA--;
        rawStr = rawStr.slice(0, endA);
        rawStyles = rawStyles.slice(0, endA);
        let startB = 0;
        while (startB < item.str.length && /\s/.test(item.str[startB])) startB++;
        const bText = item.str.slice(startB);
        const bStyles = itemStyles.slice(startB);
        if (!rawStr) {
          rawStr = bText;
          rawStyles = bStyles;
          prevItemX1 = item.x1;
          prevHadLigature = Boolean(item.hadLigature);
          continue;
        }
        if (!bText) continue;
        prevItemX1 = prevItemX1 !== null ? Math.max(prevItemX1, item.x1) : item.x1;
        let sep = " ";
        if (/[a-zA-Z]{2,}-$/.test(rawStr) && /^[a-z]{2,}/.test(bText)) { rawStr = rawStr.slice(0, -1); rawStyles = rawStyles.slice(0, -1); sep = ""; }
        else if (/[\u4e00-\u9fff，。！？；：、（）《》“”‘’]$/.test(rawStr) && /^[\u4e00-\u9fff，。！？；：、（）《》“”‘’]/.test(bText)) sep = "";
        else if (/^[,.;:!?)\]}%”’]/.test(bText) || endsWithOpenQuote(rawStr)) sep = "";
        else if (!explicitSpace && (item.hadLigature || prevHadLigature) && Math.abs(physicalGap) < medianHeight * 0.25) sep = "";
        else if (!explicitSpace && Math.abs(physicalGap) < medianHeight * 0.09) sep = "";
        const sepStyles: CharStyle[] = sep ? [rawStyles[rawStyles.length - 1]] : [];
        rawStr = rawStr + sep + bText;
        rawStyles = rawStyles.concat(sepStyles, bStyles);
        prevHadLigature = Boolean(item.hadLigature);
      }
      const collapsed = collapseStyledWhitespace(rawStr, rawStyles);
      const text = collapsed.text;
      const lineRuns = collapsed.runs;
      // Dominant height & font family weighted by character count so tiny folios/superscripts never skew a line.
      const byHeight = new Map<number, number>();
      const byFamily = new Map<string, number>();
      for (const i of curItems) {
        const len = Math.max(1, i.str.trim().length);
        const hk = Math.round(i.height * 2) / 2;
        byHeight.set(hk, (byHeight.get(hk) || 0) + len);
        byFamily.set(i.fontFamily, (byFamily.get(i.fontFamily) || 0) + len);
      }
      const domHeightKey = [...byHeight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const domFamily = [...byFamily.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
      const heights = curItems.map((i) => i.height).filter((h) => Math.abs(h - (domHeightKey || h)) <= 1.5);
      const lineHeight = heights.length > 0 ? median(heights) : domHeightKey || 11;
      const x0 = Math.min(...curItems.map((i) => i.x));
      const x1 = Math.max(...curItems.map((i) => i.x1));
      const y = curItems.reduce((s, i) => s + i.y, 0) / curItems.length;
      if (text.length > 0) {
        lines.push({ y, height: lineHeight, text, x0, x1, fontFamily: domFamily, ...(lineRuns.length ? { runs: lineRuns } : {}) });
      }
      curItems = [];
    };

    for (const it of group) {
      if (curItems.length > 0) {
        const domH = curItems[curItems.length - 1].height;
        const gapX = it.x - curX1;
        // Large horizontal whitespace is a gutter or column-aligned page number, never a single sentence.
        if (gapX > Math.max(domH, it.height) * 2.4) {
          flushGroup();
        }
      }
      if (curItems.length === 0) curX1 = it.x1;
      else curX1 = Math.max(curX1, it.x1);
      curItems.push(it);
    }
    flushGroup();
  }

  // Drop tiny footer folios (e.g. 7pt page numbers like "12" or "12.") even slightly above the bottom band
  return lines.filter((l) => !(l.height <= 7.5 && l.text.length <= 8 && /^[-–—•\s.]*\d{1,4}[-–—•\s.]*$/.test(l.text)));
}

/**
 * Character-weighted dominant body font size across the whole document.
 */
export function estimateBodyFontSize(pagesLines: RichVisualLine[][]): number {
  const weights = new Map<number, number>();
  for (const lines of pagesLines) {
    for (const l of lines) {
      if (l.text.length < 2) continue;
      // Round to nearest 0.5pt bucket
      const bucket = Math.round(l.height * 2) / 2;
      const chars = l.text.length;
      weights.set(bucket, (weights.get(bucket) || 0) + chars);
    }
  }
  if (weights.size === 0) return 11;
  // Take weighted median so huge display titles on a few pages cannot pull body size up.
  const entries = [...weights.entries()].sort((a, b) => a[0] - b[0]);
  const totalChars = entries.reduce((s, e) => s + e[1], 0);
  let acc = 0;
  for (const [size, w] of entries) {
    acc += w;
    if (acc >= totalChars * 0.5) return size;
  }
  return entries[0][0];
}

/**
 * Finds a two-column gutter x coordinate, or null for single-column flow.
 */
export function detectColumnGutter(
  lines: RichVisualLine[],
  pageWidth: number,
  bodySize: number
): number | null {
  if (lines.length < 6 || pageWidth <= 0) return null;
  const bodyLines = lines.filter((l) => l.height < bodySize * 1.9 && l.text.length >= 8);
  if (bodyLines.length < 6) return null;

  const minGx = pageWidth * 0.34;
  const maxGx = pageWidth * 0.66;
  const maxCross = Math.floor(bodyLines.length * 0.03);

  // Find contiguous whitespace corridors where almost no body line crosses.
  const corridors: Array<{ x0: number; x1: number }> = [];
  let openStart: number | null = null;
  for (let gx = minGx; gx <= maxGx; gx += 1) {
    let cross = 0;
    for (const l of bodyLines) {
      if (l.x0 < gx - 1.5 && l.x1 > gx + 1.5) cross++;
    }
    const ok = cross <= maxCross;
    if (ok && openStart === null) openStart = gx;
    if (!ok && openStart !== null) {
      corridors.push({ x0: openStart, x1: gx - 1 });
      openStart = null;
    }
  }
  if (openStart !== null) corridors.push({ x0: openStart, x1: maxGx });

  let bestGx: number | null = null;
  let bestScore = -Infinity;
  for (const c of corridors) {
    const gx = (c.x0 + c.x1) / 2;
    const left = bodyLines.filter((l) => l.x1 <= gx + 1.5).length;
    const right = bodyLines.filter((l) => l.x0 >= gx - 1.5).length;
    if (left < 4 || right < 4) continue;
    if (left < bodyLines.length * 0.2 || right < bodyLines.length * 0.2) continue;
    const corridorWidth = c.x1 - c.x0;
    const balance = Math.min(left, right) / Math.max(left, right);
    const centerDist = Math.abs(gx - pageWidth * 0.5) / pageWidth;
    const score = corridorWidth * 0.5 + balance * 20 - centerDist * 40;
    if (score > bestScore) {
      bestScore = score;
      bestGx = gx;
    }
  }
  return bestGx;
}

interface OrderedLine {
  line: RichVisualLine;
  /** True when this line follows in the same natural reading flow (no column jump / full-width break). */
  contiguous: boolean;
  /** Width available to this line (column width or full text width), used to detect full lines. */
  flowRight: number;
}

function orderLinesForReading(
  lines: RichVisualLine[],
  pageWidth: number,
  bodySize: number
): OrderedLine[] {
  const gx = detectColumnGutter(lines, pageWidth, bodySize);
  if (gx === null) {
    const sorted = [...lines].sort((a, b) => (Math.abs(a.y - b.y) > 2 ? b.y - a.y : a.x0 - b.x0));
    const right = pageWidth > 0 ? pageWidth - Math.min(...sorted.map((l) => l.x0)) : 600;
    return sorted.map((line, idx) => ({
      line,
      contiguous: idx > 0,
      flowRight: right,
    }));
  }

  const fullLeft = Math.min(...lines.map((l) => l.x0));
  const fullRight = Math.max(...lines.map((l) => l.x1), pageWidth - fullLeft);
  const out: OrderedLine[] = [];
  let leftQueue: RichVisualLine[] = [];
  let rightQueue: RichVisualLine[] = [];

  const flushQueues = () => {
    if (leftQueue.length === 0 && rightQueue.length === 0) return;
    const ls = [...leftQueue].sort((a, b) => b.y - a.y);
    const rs = [...rightQueue].sort((a, b) => b.y - a.y);
    ls.forEach((line, i) => {
      out.push({ line, contiguous: i > 0, flowRight: gx - 6 });
    });
    rs.forEach((line, i) => {
      // First line of a column is contiguous with the last line of the previous column only via merge check.
      out.push({ line, contiguous: i > 0, flowRight: fullRight });
    });
    leftQueue = [];
    rightQueue = [];
  };

  const sortedAll = [...lines].sort((a, b) => (Math.abs(a.y - b.y) > 2 ? b.y - a.y : a.x0 - b.x0));
  for (const line of sortedAll) {
    const isFullWidth =
      line.height >= bodySize * 1.9 || (line.x0 < gx - 28 && line.x1 > gx + 28);
    if (isFullWidth) {
      flushQueues();
      out.push({ line, contiguous: false, flowRight: fullRight });
    } else if (line.x1 <= gx + 2) {
      leftQueue.push(line);
    } else if (line.x0 >= gx - 2) {
      rightQueue.push(line);
    } else {
      // Slightly overlaps the gutter boundary without being a full-width element: assign by anchor x0.
      if (line.x0 < gx) leftQueue.push(line);
      else rightQueue.push(line);
    }
  }
  flushQueues();
  return out;
}

function endsSentence(text: string): boolean {
  return /[.!?。！？”"’']$/.test(text.trim());
}

/**
 * Pure geometry + typography illustration detector: locates clusters of vector paths / images
 * that form real artwork while ignoring page backgrounds, rule lines, badges and text highlight boxes.
 */
export function findIllustrationRegions(
  items: PdfTextItem[],
  pathBoxes: number[][],
  pageWidth: number,
  pageHeight: number
): PdfRect[] {
  const pageArea = pageWidth * pageHeight;
  if (pageArea <= 0 || pathBoxes.length === 0) return [];

  const textRects: PdfRect[] = items
    .filter((it) => it.str.trim().length > 0)
    .map((it) => {
      const h = it.height > 0 ? it.height : 11;
      return { x0: it.x, x1: it.x + itemWidth(it), y0: it.y - h * 0.2, y1: it.y + h * 0.95 };
    });

  const candidates: PdfRect[] = [];
  for (const b of pathBoxes) {
    if (!b || b.length < 4) continue;
    const x0 = Math.min(b[0], b[2]);
    const x1 = Math.max(b[0], b[2]);
    const y0 = Math.min(b[1], b[3]);
    const y1 = Math.max(b[1], b[3]);
    const w = x1 - x0;
    const h = y1 - y0;
    const area = w * h;
    // Skip full-page background color fills.
    if (area >= pageArea * 0.72) continue;
    // Skip hairline rules, underlines and tiny pills (chapter badges, icons).
    if (w < 60 || h < 40) continue;
    if (area < pageArea * 0.02) continue;
    // A page clipping rectangle can enclose both the text column and an inset image.
    if (w >= pageWidth * 0.75 && h >= pageHeight * 0.8 &&
        textRects.some(t => t.y0 >= y0 && t.y1 <= y1 && t.x0 >= x0 && t.x1 <= x1)) continue;
    candidates.push({ x0, y0, x1, y1 });
  }

  // Merge overlapping or nearby boxes into artwork clusters.
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < candidates.length; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        const a = candidates[i];
        const b = candidates[j];
        const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        if (ox > -24 && oy > -24) {
          candidates[i] = {
            x0: Math.min(a.x0, b.x0),
            y0: Math.min(a.y0, b.y0),
            x1: Math.max(a.x1, b.x1),
            y1: Math.max(a.y1, b.y1),
          };
          candidates.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }

  const overlapRatio = (r: PdfRect, t: PdfRect): number => {
    const ix = Math.max(0, Math.min(r.x1, t.x1) - Math.max(r.x0, t.x0));
    const iy = Math.max(0, Math.min(r.y1, t.y1) - Math.max(r.y0, t.y0));
    const areaT = Math.max(1, (t.x1 - t.x0) * (t.y1 - t.y0));
    return (ix * iy) / areaT;
  };

  const regions: PdfRect[] = [];
  for (const c of candidates) {
    const w = c.x1 - c.x0;
    const h = c.y1 - c.y0;
    if (w * h < pageArea * 0.035 || w < 80 || h < 50) continue;
    // If artwork box swallows real text lines (text background card / table cell), do not treat as illustration.
    const swallowed = textRects.filter((t) => overlapRatio(c, t) > 0.4).length;
    if (swallowed > 0) continue;

    // Add a tasteful background-color margin around the artwork, retreating if it touches text.
    const pad = 18;
    let r: PdfRect = {
      x0: Math.max(0, c.x0 - pad),
      y0: Math.max(0, c.y0 - pad),
      x1: Math.min(pageWidth, c.x1 + pad),
      y1: Math.min(pageHeight, c.y1 + pad),
    };
    if (textRects.some((t) => overlapRatio(r, t) > 0.08)) {
      r = c;
    }
    regions.push(r);
  }

  return regions.sort((a, b) => b.y1 - a.y1);
}


/** Matches list numbering like "1. " or "2) " (excludes years like 2026). */
export function isOrderedListStart(text: string): boolean {
  const m = /^\s*(\d{1,2})[.)]\s+(\S)/.exec(text);
  if (!m) return false;
  const n = Number(m[1]);
  if (n < 1 || n > 99) return false;
  return /[A-Za-z\u4e00-\u9fff]/.test(m[2]);
}

const CALLOUT_LEAD_RE = /^(The\s+challenge|The\s+takeaway|Think|Why\s+it\s+matters|Note|Tip|Key\s+insight|Warning|Try\s+this|Prompt|Example)\s*[:：]/i;

interface TableRegionMatch {
  from: number;
  to: number;
  table: TableData;
}

/** Groups visual lines in reading order into horizontal bands sharing a y position (within a single column stream). */
function clusterBandsForSegment(lines: OrderedLine[], bodySize: number): BandGroup[] {
  const bands: BandGroup[] = [];
  for (const o of lines) {
    const last = bands[bands.length - 1];
    if (last && last.y - o.line.y <= bodySize * 0.45) {
      last.items.push(o.line);
      last.y = last.items.reduce((a, b) => a + b.y, 0) / last.items.length;
    } else {
      bands.push({ y: o.line.y, items: [o.line] });
    }
  }
  for (const b of bands) b.items.sort((a, b) => a.x0 - b.x0);
  return bands;
}

interface BandGroup {
  y: number;
  items: RichVisualLine[];
}

function isPlainWebDomainLine(text: string): boolean {
  const t = text.trim();
  return /^[a-z0-9][a-z0-9-]*(\.\s*[a-z0-9][a-z0-9-]*)+\.?$/i.test(t) && t.length <= 40 && !/\s+[a-z]{3,}\s+[a-z]{3,}/i.test(t);
}

function clusterBandColumnCells(b: BandGroup, colXs: number[], bodySize: number): string[] {
  const cells: string[][] = colXs.map(() => []);
  for (const it of b.items) {
    if (isChapterBadgeText(it.text)) continue;
    let best = 0, bestD = Infinity;
    for (let c = 0; c < colXs.length; c++) {
      const d = Math.abs(it.x0 - colXs[c]);
      if (d < bestD) { bestD = d; best = c; }
    }
    // Must start reasonably close to a column anchor
    if (bestD <= bodySize * 2.4) {
      cells[best].push(it.text.trim());
    } else if (it.x0 < colXs[0]) {
      // slightly left-shifted first column text
      cells[0].push(it.text.trim());
    } else {
      // Unknown floating text in this band: attach to last column only if its left edge is beyond last anchor
      if (it.x0 > colXs[colXs.length - 1]) cells[colXs.length - 1].push(it.text.trim());
      else cells[best].push(it.text.trim());
    }
  }
  return cells.map((parts) => parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim());
}

/** Returns true if a band behaves like a table row under the fixed column grid (does not run across columns). */
function bandFitsTableGrid(b: BandGroup, colXs: number[], bodySize: number): boolean {
  const realItems = b.items.filter((it) => !isChapterBadgeText(it.text));
  if (realItems.length === 0) return false;
  // Reject headings or sub-headings (larger sans text)
  if (realItems.some((it) => it.height >= bodySize * 1.18 && realItems.length <= 2)) return false;

  const lastColX = colXs[colXs.length - 1];
  let nearAnchorCount = 0;
  for (const it of realItems) {
    const d = Math.min(...colXs.map((cx) => Math.abs(it.x0 - cx)));
    if (d <= bodySize * 2.4) nearAnchorCount++;
    // Critical anti-prose invariant: a cell in a non-last column must not write into the next column's territory.
    let ownerCol = 0, bestD = Infinity;
    for (let c = 0; c < colXs.length; c++) {
      const dd = Math.abs(it.x0 - colXs[c]);
      if (dd < bestD) { bestD = dd; ownerCol = c; }
    }
    if (ownerCol < colXs.length - 1) {
      const nextColX = colXs[ownerCol + 1];
      // If this fragment starts near the left margin and stretches across multiple columns, it's full-width prose.
      if (it.x1 > nextColX - maxColGuard(bodySize) && it.x0 < lastColX - bodySize) return false;
    }
  }
  return nearAnchorCount >= 1;
}

function maxColGuard(bodySize: number): number {
  return Math.max(2, bodySize * 0.3);
}

function discoverColumnAnchors(seedBands: BandGroup[], bodySize: number): number[] | null {
  const frags = seedBands.flatMap((b) => b.items).filter((l) => !isChapterBadgeText(l.text));
  if (frags.length < 6) return null;
  const sortedX = [...frags].sort((a, b) => a.x0 - b.x0);
  const clusters: Array<{ xs: number[]; bandSet: Set<BandGroup>; centerX: number }> = [];
  const gapThresh = Math.max(9, bodySize * 1.15);
  for (const l of sortedX) {
    const cur = clusters[clusters.length - 1];
    if (cur && l.x0 - cur.xs[cur.xs.length - 1] <= gapThresh) {
      cur.xs.push(l.x0);
      cur.centerX = cur.xs.reduce((a, b) => a + b, 0) / cur.xs.length;
    } else {
      clusters.push({ xs: [l.x0], bandSet: new Set(), centerX: l.x0 });
    }
  }
  for (const c of clusters) {
    for (const b of seedBands) {
      if (b.items.some((it) => c.xs.some((x) => Math.abs(x - it.x0) <= 1.5))) c.bandSet.add(b);
    }
  }
  // Require >=2 occurrences in >=2 distinct bands so a single random split doesn't invent a column
  const keep = clusters
    .filter((c) => c.xs.length >= 2 && c.bandSet.size >= 2)
    .sort((a, b) => a.centerX - b.centerX)
    .map((c) => c.centerX);

  if (keep.length < 2 || keep.length > 5) return null;
  for (let i = 1; i < keep.length; i++) {
    if (keep[i] - keep[i - 1] < bodySize * 2.2) return null;
  }

  // Across seed bands, verify non-last column cells don't bleed into next column territory
  let nonLastN = 0, nonLastClean = 0;
  for (const b of seedBands) {
    for (const it of b.items) {
      if (isChapterBadgeText(it.text)) continue;
      let ci = 0, bd = Infinity;
      for (let c = 0; c < keep.length; c++) {
        const d = Math.abs(it.x0 - keep[c]);
        if (d < bd) { bd = d; ci = c; }
      }
      if (bd > bodySize * 2.4) continue;
      if (ci < keep.length - 1) {
        nonLastN++;
        if (it.x1 <= keep[ci + 1] - maxColGuard(bodySize)) nonLastClean++;
      }
    }
  }
  if (nonLastN < 4 || nonLastClean / nonLastN < 0.88) return null;

  // Need real multi-column row structure (>=2 bands with fragments in >=2 kept columns)
  const multiBands = seedBands.filter((b) => {
    const colSet = new Set<number>();
    for (const it of b.items) {
      for (let c = 0; c < keep.length; c++) {
        if (Math.abs(it.x0 - keep[c]) <= bodySize * 1.6) { colSet.add(c); break; }
      }
    }
    return colSet.size >= 2;
  }).length;
  if (multiBands < 2) return null;
  return keep;
}

function bandsToStructuredTable(bandsSlice: BandGroup[], colXs: number[], bodySize: number): TableData | null {
  const cellRows = bandsSlice.map((b) => clusterBandColumnCells(b, colXs, bodySize));
  const bandYs = bandsSlice.map((b) => {
    const ys = b.items.map((i) => i.y);
    return ys.reduce((a, v) => a + v, 0) / Math.max(1, ys.length);
  });
  const pitches: number[] = [];
  for (let i = 1; i < bandYs.length; i++) pitches.push(bandYs[i - 1] - bandYs[i]);
  pitches.sort((a, b) => a - b);
  const medPitch = pitches.length ? pitches[Math.floor(pitches.length / 2)] : bodySize * 1.4;
  const newRowGap = Math.max(medPitch * 1.48, bodySize * 1.6);

  const logicalRows: string[][] = [];
  for (let i = 0; i < cellRows.length; i++) {
    const cells = cellRows[i];
    if (cells.every((c) => !c)) continue;
    const isNew = i === 0 || (bandYs[i - 1] - bandYs[i]) > newRowGap;
    if (isNew || logicalRows.length === 0) {
      logicalRows.push(cells);
    } else {
      const last = logicalRows[logicalRows.length - 1];
      for (let c = 0; c < cells.length; c++) {
        if (!cells[c]) continue;
        last[c] = last[c] ? joinPartsWithRuns([{ text: last[c] }, { text: cells[c] }]).text : cells[c];
      }
    }
  }

  if (logicalRows.length < 3) return null;
  // Identify header row: first logical row (or first row with >=2 non-empty cells)
  const headerIdx = logicalRows.findIndex((r) => r.filter(Boolean).length >= 2);
  if (headerIdx < 0 || headerIdx > 1) return null;
  const headers = logicalRows[headerIdx];
  const rows = logicalRows.slice(headerIdx + 1).filter((r) => r.some(Boolean));
  if (rows.length < 2) return null;

  // Reject if first column rows are full prose sentences ending with periods
  const proseFirst = rows.filter((r) => r[0].length > 85 && /[.!?]$/.test(r[0])).length;
  if (proseFirst >= 2) return null;
  const multiNonEmpty = rows.filter((r) => r.filter(Boolean).length >= 2).length;
  if (multiNonEmpty < Math.max(1, Math.ceil(rows.length * 0.4))) return null;

  return { headers, rows };
}

/**
 * Strict two-stage table detector:
 *  1) discover column x-anchors from a small seed of nearby bands;
 *  2) grow downward band-by-band, stopping immediately at the first band that crosses column boundaries
 *     or breaks vertical pitch continuity (never swallowing following prose paragraphs).
 */
export function detectTableRegions(ordered: OrderedLine[], bodySize: number): TableRegionMatch[] {
  interface Seg { startIdx: number; lines: OrderedLine[] }
  const segments: Seg[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const cur = ordered[i];
    const prevSeg = segments[segments.length - 1];
    if (prevSeg && Math.abs(cur.flowRight - prevSeg.lines[prevSeg.lines.length - 1].flowRight) <= 14) {
      prevSeg.lines.push(cur);
    } else {
      segments.push({ startIdx: i, lines: [cur] });
    }
  }

  const rawMatches: TableRegionMatch[] = [];
  for (const seg of segments) {
    const bands = clusterBandsForSegment(seg.lines, bodySize);
    const idxByLine = new Map<RichVisualLine, number>();
    seg.lines.forEach((o, i) => idxByLine.set(o.line, i));
    const exactRanges = bands.map((b) => {
      const idxs = b.items.map((l) => idxByLine.get(l) ?? 0);
      return { start: Math.min(...idxs), end: Math.max(...idxs) + 1 };
    });
    const bandYs = bands.map((b) => b.items.reduce((a, it) => a + it.y, 0) / Math.max(1, b.items.length));

    let i = 0;
    while (i < bands.length) {
      // Seed window: bands from i until a large vertical gap (> bodySize * 3.4) or at most 7 bands
      const seed: BandGroup[] = [];
      let lastY = bandYs[i];
      for (let k = i; k < Math.min(bands.length, i + 7); k++) {
        const dy = k === i ? 0 : lastY - bandYs[k];
        if (k > i && dy > bodySize * 3.4) break;
        seed.push(bands[k]);
        lastY = bandYs[k];
      }
      const colXs = seed.length >= 3 ? discoverColumnAnchors(seed, bodySize) : null;
      if (!colXs) { i++; continue; }

      // Grow strict table window starting at i
      let endBand = -1;
      let prevBandY = bandYs[i];
      for (let k = i; k < bands.length && k - i < 60; k++) {
        const dy = k === i ? 0 : prevBandY - bandYs[k];
        if (k > i) {
          if (dy > bodySize * 3.35) break; // vertical separation too big -> table ended
          if (!bandFitsTableGrid(bands[k], colXs, bodySize)) break; // crossed column line -> prose below table
        }
        prevBandY = bandYs[k];
        endBand = k;
      }

      if (endBand >= i + 2) {
        const tbl = bandsToStructuredTable(bands.slice(i, endBand + 1), colXs, bodySize);
        if (tbl) {
          const fromLocal = exactRanges[i].start;
          const toLocal = exactRanges[endBand].end;
          rawMatches.push({ from: seg.startIdx + fromLocal, to: seg.startIdx + toLocal, table: tbl });
          i = endBand + 1;
          continue;
        }
      }
      i++;
    }
  }

  const out: TableRegionMatch[] = [];
  let lastEnd = -1;
  for (const m of rawMatches.sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (m.from >= lastEnd) { out.push(m); lastEnd = m.to; }
  }
  return out;
}

/**
 * Converts one PDF page's text items + optional illustration rectangles into ordered semantic blocks.
 * Handles multi-column reading order, chapter badges, serif chapter titles, sans-serif section headings,
 * bulleted lists with indented wraps, and paragraph continuation flags for cross-column/page merging.
 */
export function reconstructRichPageBlocks(opts: {
  items: PdfTextItem[];
  page: number;
  pageWidth: number;
  pageHeight: number;
  bodySize?: number;
  illustrations?: PdfRect[];
}): PdfPageBlock[] {
  const { items, page, pageWidth, pageHeight, illustrations = [] } = opts;
  const lines = buildVisualLines(items, pageWidth, pageHeight);
  if (lines.length === 0 && illustrations.length === 0) return [];

  const bodySize = opts.bodySize || estimateBodyFontSize([lines]) || 11;

  // Collect line spacings inside body text for paragraph-break estimation.
  const ordered = orderLinesForReading(lines, pageWidth, bodySize);
  const bodyOrdered = ordered.filter((o) => o.line.height < bodySize * 1.5);
  const gaps: number[] = [];
  for (let i = 1; i < bodyOrdered.length; i++) {
    if (!bodyOrdered[i].contiguous) continue;
    const g = bodyOrdered[i - 1].line.y - bodyOrdered[i].line.y;
    if (g > 0 && g < bodySize * 3.5) gaps.push(g);
  }
  // Clamp typical line gap so sparse pages with only 2-3 text lines cannot inflate paragraph thresholds.
  const typicalGap = Math.min(median(gaps) || bodySize * 1.35, bodySize * 1.85);
  const paraGapThreshold = typicalGap * 1.45;

  // Detect structured tables before paragraph flattening
  const tableRegions = detectTableRegions(ordered, bodySize);
  const tableAtStart = new Map<number, { to: number; table: TableData }>();
  const tableSkip = new Set<number>();
  for (const tr of tableRegions) {
    tableAtStart.set(tr.from, { to: tr.to, table: tr.table });
    for (let k = tr.from + 1; k < tr.to; k++) tableSkip.add(k);
  }

  type StreamItem =
    | { type: "line"; o: OrderedLine }
    | { type: "table"; table: TableData }
    | { type: "image"; rect: PdfRect; y: number };

  const stream: StreamItem[] = [
    ...ordered.map((o, idx) => {
      if (tableAtStart.has(idx)) return { type: "table", table: tableAtStart.get(idx)!.table } as StreamItem;
      if (tableSkip.has(idx)) return null;
      return { type: "line", o } as StreamItem;
    }).filter((x): x is StreamItem => Boolean(x)),
    ...illustrations.map((rect) => ({ type: "image", rect, y: (rect.y0 + rect.y1) / 2 }) as StreamItem),
  ];

  // Merge images into stream at their visual position (images stay anchored near their column/section).
  const sortedStream: StreamItem[] = [];
  for (const s of stream) {
    if (s.type !== "image") sortedStream.push(s);
    else {
      // Insert image before the first line that sits below its vertical center (in reading order).
      let insertAt = sortedStream.length;
      for (let i = 0; i < sortedStream.length; i++) {
        const other = sortedStream[i];
        if (other.type === "line" && other.o.line.y < s.y) {
          insertAt = i;
          break;
        }
      }
      sortedStream.splice(insertAt, 0, s);
    }
  }

  // Estimate per-column base left margin (mode of body-line x0 buckets)
  const leftBuckets = new Map<number, number>();
  const rightBuckets = new Map<number, number>();
  const midX = pageWidth * 0.5;
  for (const o of ordered) {
    const l = o.line;
    if (l.height > bodySize * 1.35 || l.text.length < 20) continue;
    const b = Math.round(l.x0 / 2) * 2;
    const target = l.x0 < midX ? leftBuckets : rightBuckets;
    target.set(b, (target.get(b) || 0) + 1);
  }
  const peakBucket = (m: Map<number, number>, fallback: number) => {
    let best = fallback, bestC = -1;
    for (const [k, c] of m) { if (c > bestC) { best = k; bestC = c; } }
    return bestC >= 2 ? best : fallback;
  };
  const leftBodyX = peakBucket(leftBuckets, Math.min(...lines.map((l) => l.x0)));
  const rightBodyX = peakBucket(rightBuckets, pageWidth * 0.55);
  const bodyLeftForX = (x0: number) => (x0 < midX ? leftBodyX : rightBodyX);

  const rawBlocks: PdfPageBlock[] = [];
  let paraParts: Array<{ text: string; runs?: InlineStyleSpan[] }> = [];
  let paraLineObjs: RichVisualLine[] = [];
  let paraX0 = 0;
  let paraLastX1 = 0;
  let paraFlowRight = 0;
  let paraBodyX = 0;

  const isCardLineShape = (l: RichVisualLine, bodyX: number) =>
    l.x0 >= bodyX + bodySize * 0.8 && l.x0 <= bodyX + bodySize * 3.6;

  const flushPara = () => {
    const joined = joinPartsWithRuns(paraParts);
    const t = joined.text;
    if (t.length >= 2) {
      const width = paraFlowRight - paraX0;
      const filled = width > 60 ? paraLastX1 >= paraFlowRight - bodySize * 1.6 : false;
      const italicChars = joined.runs.reduce((acc, r) => acc + (r.italic ? r.end - r.start : 0), 0);
      const italicRatio = italicChars / Math.max(1, t.length);
      const indentedLines = paraLineObjs.filter((l) => isCardLineShape(l, paraBodyX)).length;
      const mostlyIndented = paraLineObjs.length > 0 && indentedLines / paraLineObjs.length >= 0.65;
      const hasLead = CALLOUT_LEAD_RE.test(t);
      const isCard =
        (mostlyIndented && (italicRatio >= 0.2 || hasLead)) ||
        (hasLead && italicRatio >= 0.15 && t.length <= 600);
      rawBlocks.push({
        kind: "paragraph",
        text: t,
        page,
        endsLineFilled: filled,
        endsSentence: endsSentence(t),
        ...(joined.runs.length ? { runs: joined.runs } : {}),
        ...(isCard ? { card: true } : {}),
      });
    }
    paraParts = [];
    paraLineObjs = [];
  };

  let lastProcessedLine: RichVisualLine | null = null;
  let lastWasContiguous = false;
  let lastRight = 0;
  let imageCounter = 0;

  for (let i = 0; i < sortedStream.length; i++) {
    const s = sortedStream[i];
    if (s.type === "table") {
      flushPara();
      rawBlocks.push({
        kind: "table",
        text: formatTablePlaceholder(s.table),
        page,
        tableData: s.table,
      });
      lastProcessedLine = null;
      lastWasContiguous = false;
      continue;
    }
    if (s.type === "image") {
      flushPara();
      rawBlocks.push({
        kind: "image",
        text: `pdfimg:${page}:${imageCounter++}`,
        page,
        imageRect: s.rect,
      });
      lastProcessedLine = null;
      lastWasContiguous = false;
      continue;
    }

    const { line, contiguous, flowRight } = s.o;
    const text = line.text;
    const verticalGap = lastProcessedLine && contiguous ? lastProcessedLine.y - line.y : 0;
    const isNextLineContiguous =
      i + 1 < sortedStream.length &&
      sortedStream[i + 1].type === "line" &&
      (sortedStream[i + 1] as { type: "line"; o: OrderedLine }).o.contiguous;

    // 1. Chapter pill badge (e.g. "Chapter 1")
    if (isChapterBadgeText(text) && text.length <= 24) {
      flushPara();
      rawBlocks.push({ kind: "badge", text, page });
      lastProcessedLine = line;
      lastWasContiguous = contiguous;
      lastRight = flowRight;
      continue;
    }

    // 2. Large chapter/display title
    const isDisplayTitle =
      line.height >= bodySize * 2.3 || (line.fontFamily === "serif" && line.height >= bodySize * 2.0);
    if (isDisplayTitle) {
      flushPara();
      // Merge consecutive title lines of same display size into one title.
      let fullTitle = text;
      let j = i + 1;
      while (j < sortedStream.length) {
        const ns = sortedStream[j];
        if (ns.type !== "line") break;
        const nl = ns.o.line;
        if (
          nl.height >= bodySize * 2.3 &&
          Math.abs(nl.height - line.height) <= 4 &&
          Math.abs(nl.x0 - line.x0) < 24 &&
          (line.y - nl.y) < line.height * 2.1 &&
          !isChapterBadgeText(nl.text)
        ) {
          fullTitle = joinWrappedLine(fullTitle, nl.text);
          i = j;
          j++;
        } else {
          break;
        }
      }
      rawBlocks.push({ kind: "title", text: fullTitle, page, level: 1 });
      lastProcessedLine = null;
      lastWasContiguous = false;
      continue;
    }

    // 3. Section heading (sans-serif headings like 11pt/13pt when body is 9pt; or legacy >=1.24x)
    const isDomainLike = /(?:^|\s)[a-z0-9-]+\.\s*(?:com|ai|org|net|io|co|app|dev)\b/i.test(text) && text.length < 45;
    const shortEnough = text.length <= 100 && (!/[.,;。，；]$/.test(text) || /\b[A-Z]\.$/.test(text)) && !isDomainLike;
    const isSansHeading =
      shortEnough && (line.fontFamily === "sans-serif" || /[\u4e00-\u9fff]/.test(text)) && line.height >= bodySize * 1.15;
    const isRatioHeading = shortEnough && line.height >= bodySize * 1.24;
    if (isSansHeading || isRatioHeading) {
      flushPara();
      // Merge adjacent section-heading lines that belong to a wrapped two-line heading.
      let fullHeading = text;
      let lastH = line;
      let j = i + 1;
      while (j < sortedStream.length) {
        const ns = sortedStream[j];
        if (ns.type !== "line" || !ns.o.contiguous) break;
        const nl = ns.o.line;
        const hGap = lastH.y - nl.y;
        const nlDomain = /(?:^|\s)[a-z0-9-]+\.\s*(?:com|ai|org|net|io|co|app|dev)\b/i.test(nl.text);
        const nlHeadingLike =
          nl.fontFamily === line.fontFamily &&
          nl.fontFamily === "sans-serif" &&
          nl.height >= bodySize * 1.15 &&
          Math.abs(nl.height - line.height) <= 1.2 &&
          Math.abs(nl.x0 - line.x0) < 10 &&
          hGap > 0 &&
          hGap < Math.min(typicalGap * 1.55, line.height * 1.65) &&
          !isBulletStart(nl.text) &&
          !isChapterBadgeText(nl.text) &&
          !nlDomain;
        if (nlHeadingLike && fullHeading.length + nl.text.length <= 130) {
          fullHeading = joinWrappedLine(fullHeading, nl.text);
          lastH = nl;
          i = j;
          j++;
        } else {
          break;
        }
      }
      const hLevel: 2 | 3 = isSansHeading && line.height < bodySize * 1.32 ? 3 : 2;
      rawBlocks.push({ kind: "heading", text: fullHeading, page, level: hLevel });
      lastProcessedLine = lastH;
      lastWasContiguous = false;
      lastRight = flowRight;
      continue;
    }

    // 4. Bullet list item (merges following indented wraps into the same bullet)
    if (isBulletStart(text)) {
      flushPara();
      const stripBullet = (s: string) => s.replace(/^[•●◦▪▫‣]\s*/, "").trim();
      const bulletParts: Array<{ text: string; runs?: InlineStyleSpan[] }> = [];
      const firstStripped = stripBullet(text);
      const leadOffset = Math.max(0, text.indexOf(firstStripped.slice(0, 6) || firstStripped));
      const shiftRuns = (runs?: InlineStyleSpan[]) =>
        runs ? runs.map((r) => ({ ...r, start: r.start - leadOffset, end: r.end - leadOffset })).filter((r) => r.end > 0 && r.start < firstStripped.length) : undefined;
      bulletParts.push({ text: firstStripped, runs: shiftRuns(line.runs) });
      let lastB = line;
      let lastX1 = line.x1;
      let j = i + 1;
      while (j < sortedStream.length) {
        const ns = sortedStream[j];
        if (ns.type !== "line") break;
        const nextL = ns.o.line;
        if (!ns.o.contiguous) break;
        const bGap = lastB.y - nextL.y;
        const isNextBullet = isBulletStart(nextL.text);
        const isNextHeading =
          (nextL.fontFamily === "sans-serif" && nextL.height >= bodySize * 1.15 && nextL.text.length <= 95) ||
          nextL.height >= bodySize * 1.24;
        // Wrapped lines in bulleted lists align with text after the bullet glyph (indented ~1-2.5x body size).
        const indentedForBullet =
          nextL.x0 >= line.x0 + bodySize * 0.45 && nextL.x0 <= line.x0 + bodySize * 3.8;
        const shouldMergeBulletLine =
          !isNextBullet &&
          !isNextHeading &&
          !isChapterBadgeText(nextL.text) &&
          bGap < paraGapThreshold &&
          (indentedForBullet || nextL.x0 <= line.x0 + 2);
        if (shouldMergeBulletLine) {
          const prevFilled = lastX1 >= flowRight - bodySize * 1.6;
          const curJoined = joinPartsWithRuns(bulletParts).text;
          if (indentedForBullet || prevFilled || !endsSentence(curJoined)) {
            bulletParts.push({ text: nextL.text, runs: nextL.runs });
            lastB = nextL;
            lastX1 = nextL.x1;
            i = j;
            j++;
            continue;
          }
        }
        break;
      }
      const bJoined = joinPartsWithRuns(bulletParts);
      const bulletText = bJoined.text;
      const shiftedRuns = bJoined.runs.map((r) => ({ ...r, start: r.start + 2, end: r.end + 2 }));
      rawBlocks.push({
        kind: "bullet",
        text: `• ${bulletText}`,
        page,
        endsSentence: endsSentence(bulletText),
        endsLineFilled: lastX1 >= flowRight - bodySize * 1.6,
        ...(shiftedRuns.length ? { runs: shiftedRuns } : {}),
      });
      lastProcessedLine = lastB;
      lastWasContiguous = false;
      lastRight = flowRight;
      continue;
    }

    // 5. Numbered list item (e.g. "1. ", "2. "): keep each item independent with hanging wraps
    if (isOrderedListStart(text)) {
      flushPara();
      const itemParts: Array<{ text: string; runs?: InlineStyleSpan[] }> = [{ text, runs: line.runs }];
      let lastL = line;
      let lastX1Item = line.x1;
      let j = i + 1;
      while (j < sortedStream.length) {
        const ns = sortedStream[j];
        if (ns.type !== "line" || !ns.o.contiguous) break;
        const nl = ns.o.line;
        const gap = lastL.y - nl.y;
        if (gap > paraGapThreshold) break;
        if (isOrderedListStart(nl.text) || isBulletStart(nl.text)) break;
        if (nl.fontFamily === "sans-serif" && nl.height >= bodySize * 1.15 && nl.text.length <= 95) break;
        if (nl.height >= bodySize * 1.3 || isChapterBadgeText(nl.text)) break;
        const hangingWrap = nl.x0 >= line.x0 + bodySize * 0.8 && nl.x0 <= line.x0 + bodySize * 5.5;
        const flushContinuation = lastX1Item >= flowRight - bodySize * 1.5 && !endsSentence(joinPartsWithRuns(itemParts).text);
        if (!hangingWrap && !flushContinuation) break;
        itemParts.push({ text: nl.text, runs: nl.runs });
        lastL = nl;
        lastX1Item = nl.x1;
        i = j;
        j++;
      }
      const joinedItem = joinPartsWithRuns(itemParts);
      rawBlocks.push({
        kind: "bullet",
        text: joinedItem.text,
        page,
        endsSentence: endsSentence(joinedItem.text),
        endsLineFilled: lastX1Item >= flowRight - bodySize * 1.6,
        ...(joinedItem.runs.length ? { runs: joinedItem.runs } : {}),
      });
      lastProcessedLine = lastL;
      lastWasContiguous = false;
      lastRight = flowRight;
      continue;
    }

    // 6. Regular body paragraph line
    const bodyX = bodyLeftForX(line.x0);
    const cardNow = isCardLineShape(line, bodyX);
    if (!contiguous || !lastProcessedLine) {
      flushPara();
      paraParts = [{ text, runs: line.runs }];
      paraLineObjs = [line];
      paraX0 = line.x0;
      paraLastX1 = line.x1;
      paraFlowRight = flowRight;
      paraBodyX = bodyX;
    } else {
      const isParaBreakByGap = verticalGap > paraGapThreshold;
      const prevFilled = lastRight > 0 ? lastProcessedLine.x1 >= lastRight - bodySize * 2 : false;
      const indentBreak =
        prevFilled &&
        endsSentence(lastProcessedLine.text) &&
        line.x0 > lastProcessedLine.x0 + bodySize * 1.2;
      const shortLineBreak =
        lastProcessedLine.text.length < 46 &&
        endsSentence(lastProcessedLine.text) &&
        line.x0 <= lastProcessedLine.x0 + 2 &&
        verticalGap > typicalGap * 1.18;
      // Callout card vs plain body boundary: never glue a card into surrounding prose
      const prevCardNow = paraLineObjs.length > 0 && paraLineObjs.filter((l) => isCardLineShape(l, paraBodyX)).length / paraLineObjs.length >= 0.6;
      const cardBoundaryBreak = cardNow !== prevCardNow && (cardNow || Math.abs(line.x0 - lastProcessedLine.x0) > bodySize * 0.8);
      // Bilingual script boundary: never glue a pure Chinese subtitle/paragraph into a pure English paragraph (or vice versa)
      const prevCjkCount = (lastProcessedLine.text.match(/[\u4e00-\u9fff]/g) || []).length;
      const prevLatinCount = (lastProcessedLine.text.match(/[A-Za-z]/g) || []).length;
      const nextCjkCount = (text.match(/[\u4e00-\u9fff]/g) || []).length;
      const nextLatinCount = (text.match(/[A-Za-z]/g) || []).length;
      const prevPureCjk = prevCjkCount >= 2 && prevLatinCount === 0;
      const prevPureLatin = prevLatinCount >= 4 && prevCjkCount === 0;
      const nextPureCjk = nextCjkCount >= 2 && nextLatinCount === 0;
      const nextPureLatin = nextLatinCount >= 4 && nextCjkCount === 0;
      const bilingualBoundaryBreak =
        (prevPureCjk &&
          nextPureLatin &&
          (!prevFilled || lastProcessedLine.text.length <= 36 || endsSentence(lastProcessedLine.text))) ||
        (prevPureLatin &&
          nextPureCjk &&
          (!prevFilled || endsSentence(lastProcessedLine.text)));
      if (isParaBreakByGap || indentBreak || shortLineBreak || cardBoundaryBreak || bilingualBoundaryBreak) {
        flushPara();
        paraParts = [{ text, runs: line.runs }];
        paraLineObjs = [line];
        paraX0 = line.x0;
        paraLastX1 = line.x1;
        paraFlowRight = flowRight;
        paraBodyX = bodyX;
      } else {
        paraParts.push({ text, runs: line.runs });
        paraLineObjs.push(line);
        paraLastX1 = line.x1;
        if (line.x0 < paraX0) paraX0 = line.x0;
      }
    }
    lastProcessedLine = line;
    lastWasContiguous = contiguous;
    lastRight = flowRight;
    void isNextLineContiguous;
  }

  flushPara();

  // Divider pages (cover/chapter splash pages) carry only badge + big title (+ artwork).
  // Put images right after the page title so in single-chapter mode the title precedes its artwork.
  const hasBodyText = rawBlocks.some(
    (b) => b.kind === "paragraph" || b.kind === "bullet" || b.kind === "heading" || b.kind === "table"
  );
  if (!hasBodyText) {
    const titles = rawBlocks.filter((b) => b.kind === "title");
    const images = rawBlocks.filter((b) => b.kind === "image");
    const badges = rawBlocks.filter((b) => b.kind === "badge");
    const others = rawBlocks.filter(
      (b) => b.kind !== "title" && b.kind !== "image" && b.kind !== "badge"
    );
    return [...badges, ...titles, ...images, ...others];
  }

  return rawBlocks;
}

/**
 * Assembles chapter text from rich blocks: joins cross-page/cross-column broken sentences,
 * skips pill badges and duplicate divider/first-page titles, and inserts image paragraphs.
 */
function assembleRichChapterWithExtras(opts: {
  blocks: PdfPageBlock[];
  chapterTitle?: string;
  singleDoc?: boolean;
  imageUrls?: Record<string, string>;
}): { paragraphs: string[]; extras: Array<PdfParagraphExtra | undefined> } {
  const { blocks, chapterTitle = "", singleDoc = false, imageUrls } = opts;
  const filtered = blocks.filter((b) => !b.skipInBody && b.kind !== "badge");

  // Remove duplicate big title when it matches chapter title (chapter-doc mode) or repeats in single-doc mode.
  const bodyBlocks: PdfPageBlock[] = [];
  let lastSeenBigTitleNorm = "";
  let hasProseSinceTitle = false;

  for (const b of filtered) {
    if (b.kind === "title") {
      const norm = normalizeTextForCompare(b.text);
      if (singleDoc) {
        const repeatsPrevTitle = norm && norm === lastSeenBigTitleNorm && !hasProseSinceTitle;
        if (repeatsPrevTitle) continue;
        lastSeenBigTitleNorm = norm;
        hasProseSinceTitle = false;
        bodyBlocks.push({ ...b, level: 1 });
      } else {
        // Chapter-document mode: document header already displays chapterTitle.
        const matchesChapter = chapterTitle ? titlesMatch(b.text, chapterTitle) : false;
        const repeatsPrevTitle = Boolean(norm) && norm === lastSeenBigTitleNorm && !hasProseSinceTitle;
        if (matchesChapter || repeatsPrevTitle) {
          if (!lastSeenBigTitleNorm) lastSeenBigTitleNorm = norm || normalizeTextForCompare(chapterTitle);
          continue;
        }
        bodyBlocks.push({ ...b, kind: "heading", level: 2 });
        lastSeenBigTitleNorm = norm;
      }
    } else {
      if (b.kind === "paragraph" || b.kind === "bullet" || b.kind === "heading") hasProseSinceTitle = true;
      bodyBlocks.push(b);
    }
  }

  // Merge cross-column / cross-page paragraphs that broke mid-sentence or on a full line.
  const merged: PdfPageBlock[] = [];
  for (const b of bodyBlocks) {
    const prev = merged[merged.length - 1];
    if (prev?.kind === "heading" && b.kind === "heading" && b.page === prev.page + 1 &&
        prev.level === b.level && prev.text.length >= 12 && /[\u4e00-\u9fff]$/.test(prev.text) && /^[\u4e00-\u9fff]{1,5}$/.test(b.text)) {
      prev.text += b.text;
      continue;
    }
    if (prev && b.kind === "paragraph" && prev.kind === "paragraph") {
      const prevCanContinue = prev.endsSentence === false && !prev.card && !b.card && (prev.page !== b.page || prev.endsLineFilled);
      if (prevCanContinue) {
        const j = joinPartsWithRuns([{ text: prev.text, runs: prev.runs }, { text: b.text, runs: b.runs }]);
        prev.text = j.text;
        prev.runs = j.runs.length ? j.runs : undefined;
        prev.endsLineFilled = b.endsLineFilled;
        prev.endsSentence = b.endsSentence;
        continue;
      }
    }
    if (
      prev &&
      prev.kind === "bullet" &&
      b.kind === "paragraph" &&
      prev.endsSentence === false
    ) {
      const j = joinPartsWithRuns([{ text: prev.text, runs: prev.runs }, { text: b.text, runs: b.runs }]);
      prev.text = j.text;
      prev.runs = j.runs.length ? j.runs : undefined;
      prev.endsSentence = b.endsSentence;
      prev.endsLineFilled = b.endsLineFilled;
      continue;
    }
    merged.push({ ...b });
  }

  const out: string[] = [];
  const extras: Array<PdfParagraphExtra | undefined> = [];
  for (const b of merged) {
    const pushExtra = (e?: PdfParagraphExtra) => extras.push({ pdfPage: b.page, ...e });
    if (b.kind === "image") {
      const url = imageUrls?.[b.text];
      if (url) { out.push(formatImageParagraph(url, "")); pushExtra(undefined); }
      continue;
    }
    if (b.kind === "table" && b.tableData) {
      out.push(formatTablePlaceholder(b.tableData));
      pushExtra({ table: b.tableData });
    } else if (b.kind === "heading") {
      const prefix = b.level === 3 ? "### " : "## ";
      out.push(`${prefix}${b.text.replace(/^#{1,3}\s+/, "")}`);
      pushExtra(undefined);
    } else if (b.kind === "title") {
      out.push(`# ${b.text.replace(/^#{1,3}\s+/, "")}`);
      pushExtra(undefined);
    } else if (b.text.trim().length > 0) {
      const clean = b.text.trim();
      // Align runs after trimming outer whitespace
      const lead = b.text.length - b.text.trimStart().length;
      const adjRuns = b.runs
        ? b.runs
            .map((r) => ({ ...r, start: r.start - lead, end: r.end - lead }))
            .map((r) => ({ ...r, start: Math.max(0, r.start), end: Math.min(clean.length, r.end) }))
            .filter((r) => r.end - r.start >= 1)
        : [];
      out.push(clean);
      pushExtra({ ...(adjRuns.length ? { runs: adjRuns } : {}), ...(b.card ? { card: true } : {}) });
    }
  }
  return { paragraphs: out, extras };
}

export function assembleRichChapterParagraphs(opts: {
  blocks: PdfPageBlock[];
  chapterTitle?: string;
  singleDoc?: boolean;
  imageUrls?: Record<string, string>;
}): string[] {
  return assembleRichChapterWithExtras(opts).paragraphs;
}

/**
 * Legacy string-only page reconstruction (kept compatible for callers/tests), powered by the
 * upgraded line builder so two-column rows are not interleaved when width/fontFamily is present.
 */
export function reconstructPageParagraphs(items: PdfTextItem[]): string[] {
  const pageHeightGuess = items.length > 0 ? Math.max(...items.map((i) => i.y)) + 50 : 800;
  const lines = buildVisualLines(items, 0, pageHeightGuess);
  if (lines.length === 0) return [];

  // Estimate median height in legacy unweighted manner to preserve old thresholds.
  const medianHeight = median(lines.map((l) => l.height)) || 11;
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const gap = lines[i - 1].y - lines[i].y;
    if (gap > 0 && gap < medianHeight * 4) gaps.push(gap);
  }
  const typicalGap = median(gaps) || medianHeight * 1.35;
  const paragraphGapThreshold = typicalGap * 1.42;

  const paragraphs: string[] = [];
  let buffer = "";
  const flush = () => {
    const t = buffer.trim();
    if (t.length >= 2) paragraphs.push(t);
    buffer = "";
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prev = i > 0 ? lines[i - 1] : null;
    const verticalGap = prev ? prev.y - line.y : 0;

    const isHeading =
      line.height >= medianHeight * 1.24 && line.text.length <= 120 && !/[.,;]$/.test(line.text);
    if (isHeading) {
      flush();
      paragraphs.push(`## ${line.text}`);
      continue;
    }

    const isBullet = /^([•●◦▪▫-]|(?:\d{1,2}\.))\s+/.test(line.text);
    if (isBullet) {
      flush();
      buffer = line.text.replace(/^[•●◦▪▫-]\s+/, "• ");
      continue;
    }

    const prevEndsSentence = prev ? /[.!?:”"’'。！？]$/.test(prev.text) : false;
    const isShortBreak =
      prev !== null &&
      prevEndsSentence &&
      prev.text.length < 52 &&
      /^[A-Z“"'\u4e00-\u9fff]/.test(line.text);

    if (prev && (verticalGap > paragraphGapThreshold || isShortBreak)) {
      flush();
    }
    buffer = joinWrappedLine(buffer, line.text);
  }

  flush();
  return paragraphs;
}

export function stripRepeatedRunningHeaders(pageParagraphs: string[][]): string[][] {
  if (pageParagraphs.length < 4) return pageParagraphs;

  const firstCounts = new Map<string, number>();
  const lastCounts = new Map<string, number>();

  const normalizeKey = (s: string) =>
    s
      .replace(/^##\s+/, "")
      .replace(/\d+/g, "#")
      .trim()
      .toLowerCase();

  for (const paras of pageParagraphs) {
    if (paras.length === 0) continue;
    const first = paras[0];
    if (first.length <= 90) {
      const k = normalizeKey(first);
      firstCounts.set(k, (firstCounts.get(k) || 0) + 1);
    }
    if (paras.length > 1) {
      const last = paras[paras.length - 1];
      if (last.length <= 90) {
        const k = normalizeKey(last);
        lastCounts.set(k, (lastCounts.get(k) || 0) + 1);
      }
    }
  }

  const threshold = Math.max(3, Math.ceil(pageParagraphs.length * 0.35));
  const repeatedHeaders = new Set(
    [...firstCounts.entries()].filter(([, c]) => c >= threshold).map(([k]) => k)
  );
  const repeatedFooters = new Set(
    [...lastCounts.entries()].filter(([, c]) => c >= threshold).map(([k]) => k)
  );

  return pageParagraphs.map((paras) => {
    let start = 0;
    let end = paras.length;
    if (start < end && paras[start].length <= 90 && repeatedHeaders.has(normalizeKey(paras[start]))) {
      start++;
    }
    if (end - 1 >= start && paras[end - 1].length <= 90 && repeatedFooters.has(normalizeKey(paras[end - 1]))) {
      end--;
    }
    return paras.slice(start, end);
  });
}

/**
 * Detects a printed Contents page (no PDF bookmarks needed) and cross-checks every entry's page number
 * against a matching display title on that target page. Only verified entries are returned.
 */
export function detectTocOutline(
  rawItemsByPage: PdfTextItem[][],
  richPages: PdfPageBlock[][],
  pageCount: number
): { outline: PdfOutlineEntry[]; tocPageNumbers: number[] } {
  interface TocCandidate {
    title: string;
    pageNumber: number;
    pageOfToc: number;
  }

  const candidates: TocCandidate[] = [];
  const tocPages = new Set<number>();
  const scanLimit = Math.min(20, rawItemsByPage.length);

  for (let p = 0; p < scanLimit; p++) {
    const items = rawItemsByPage[p] || [];
    // Group raw items into visual rows on this page (tolerating wider gaps so trailing page numbers stay attached).
    const valid = items.filter((it) => it.str.trim().length > 0);
    if (valid.length < 6) continue;
    const sorted = [...valid].sort((a, b) => (Math.abs(a.y - b.y) > 3 ? b.y - a.y : a.x - b.x));
    const rows: PdfTextItem[][] = [];
    for (const it of sorted) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last[0].y - it.y) <= 3.5) last.push(it);
      else rows.push([it]);
    }

    const pageCandidates: TocCandidate[] = [];
    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      if (row.length < 2) continue;
      const last = row[row.length - 1];
      const lastStr = last.str.trim();
      if (!/^\d{1,3}$/.test(lastStr)) continue;
      const pgNum = Number(lastStr);
      if (pgNum < 1 || pgNum > pageCount) continue;

      const rest = row.slice(0, -1);
      const lastRest = rest[rest.length - 1];
      const restX1 = lastRest.x + itemWidth(lastRest);
      // The page number must sit to the right separated by whitespace (typical TOC leader gap).
      if (last.x - restX1 < 12) continue;
      const title = rest
        .map((i) => i.str.trim())
        .filter(Boolean)
        .reduce((acc, s) => joinWrappedLine(acc, s), "");
      if (title.length < 2 || title.length > 110 || /^contents$|^目录$|^table of contents$/i.test(title)) continue;
      pageCandidates.push({ title, pageNumber: pgNum, pageOfToc: p + 1 });
    }

    // Verify strictly ascending page numbers (a hallmark of a real TOC list).
    if (pageCandidates.length >= 3) {
      const lis: TocCandidate[] = [];
      for (const c of pageCandidates) {
        if (lis.length === 0 || c.pageNumber > lis[lis.length - 1].pageNumber) lis.push(c);
      }
      if (lis.length >= 3) {
        for (const c of lis) candidates.push(c);
        tocPages.add(p + 1);
      }
    }
  }

  // Deduplicate by target page (keep first TOC page occurrence).
  const seenPage = new Set<number>();
  const deduped: TocCandidate[] = [];
  for (const c of candidates.sort((a, b) => a.pageNumber - b.pageNumber || a.pageOfToc - b.pageOfToc)) {
    if (seenPage.has(c.pageNumber)) continue;
    seenPage.add(c.pageNumber);
    deduped.push(c);
  }

  // Cross-check with actual page title blocks on target pages.
  const verified: PdfOutlineEntry[] = [];
  for (const c of deduped) {
    const blocks = richPages[c.pageNumber - 1] || [];
    const pageTitles = blocks.filter((b) => b.kind === "title").map((b) => b.text);
    const matched = pageTitles.some((t) => titlesMatch(t, c.title));
    if (matched) verified.push({ title: c.title.trim(), pageNumber: c.pageNumber });
  }

  if (verified.length >= 2) {
    return { outline: verified, tocPageNumbers: [...tocPages].sort((a, b) => a - b) };
  }

  // Fallback pass for ebook-converted PDFs whose printed 目录/Contents pages list chapter titles WITHOUT page numbers.
  const unnumberedTocPages: number[] = [];
  const unnumberedTitles: string[] = [];
  let inTocPages = false;
  for (let p = 0; p < scanLimit; p++) {
    const items = rawItemsByPage[p] || [];
    const valid = items.filter((it) => it.str.trim().length > 0);
    if (valid.length === 0) continue;
    const sorted = [...valid].sort((a, b) => (Math.abs(a.y - b.y) > 3 ? b.y - a.y : a.x - b.x));
    const rows: string[] = [];
    let curRow: PdfTextItem[] = [];
    for (const it of sorted) {
      if (curRow.length > 0 && Math.abs(curRow[0].y - it.y) <= 3.5) {
        curRow.push(it);
      } else {
        if (curRow.length > 0) {
          curRow.sort((a, b) => a.x - b.x);
          rows.push(curRow.map((x) => x.str.trim()).filter(Boolean).reduce((acc, s) => joinWrappedLine(acc, s), ""));
        }
        curRow = [it];
      }
    }
    if (curRow.length > 0) {
      curRow.sort((a, b) => a.x - b.x);
      rows.push(curRow.map((x) => x.str.trim()).filter(Boolean).reduce((acc, s) => joinWrappedLine(acc, s), ""));
    }

    const hasTocHeader = rows.some((r) => /^(?:目录|contents|table of contents)$/i.test(r.trim()));
    if (!inTocPages && !hasTocHeader) continue;

    const shortLines = rows.filter((r) => {
      const t = r.trim();
      return t.length >= 2 && t.length <= 105 && !isPageNumberNoise(t);
    });
    const avgLen =
      shortLines.length > 0
        ? shortLines.reduce((sum, s) => sum + s.length, 0) / shortLines.length
        : 999;
    const looksLikeTocContinuation =
      hasTocHeader || (inTocPages && shortLines.length >= 4 && shortLines.length / Math.max(1, rows.length) >= 0.7 && avgLen <= 65);

    if (!looksLikeTocContinuation) {
      if (inTocPages) break;
      continue;
    }

    inTocPages = true;
    unnumberedTocPages.push(p + 1);
    for (const line of shortLines) {
      const t = line.trim();
      if (/^(?:目录|contents|table of contents|封面|cover|版权信息|copyright)$/i.test(t)) continue;
      if (/^\d+[.、)\s]+(?:目录|封面|版权信息|cover|copyright)$/i.test(t)) continue;
      unnumberedTitles.push(t);
    }
  }

  if (unnumberedTitles.length >= 2 && unnumberedTocPages.length > 0) {
    const startSearchPage = unnumberedTocPages[unnumberedTocPages.length - 1] + 1;
    let cursorPage = startSearchPage;
    const matchedOutline: PdfOutlineEntry[] = [];
    const usedPages = new Set<number>();

    const stripLeadingNum = (s: string) => s.replace(/^(?:\d+[.、)\s]+|[IVXLC]+[.、)\s]+)/i, "").trim();

    for (const title of unnumberedTitles) {
      const bare = stripLeadingNum(title);
      if (bare.length < 2) continue;
      for (let pg = cursorPage; pg <= pageCount; pg++) {
        const blocks = richPages[pg - 1] || [];
        const candidatesOnPage = blocks
          .filter((b) => b.kind === "title" || b.kind === "heading" || (b.kind === "paragraph" && b.text.length <= 110))
          .map((b) => b.text);
        const hit = candidatesOnPage.some(
          (t) => titlesMatch(t, title) || titlesMatch(stripLeadingNum(t), bare)
        );
        if (hit) {
          if (!usedPages.has(pg)) {
            usedPages.add(pg);
            matchedOutline.push({ title, pageNumber: pg });
          }
          cursorPage = pg;
          break;
        }
      }
    }

    if (matchedOutline.length >= 2) {
      return { outline: matchedOutline, tocPageNumbers: unnumberedTocPages };
    }
  }

  return { outline: [], tocPageNumbers: [] };
}

function countWords(paragraphs: string[]): number {
  const joined = paragraphs
    .filter((p) => !p.startsWith("[图片]") && !p.startsWith("#"))
    .join(" ");
  const enWords = (joined.match(/[A-Za-z0-9'-]+/g) || []).length;
  const cjkChars = (joined.match(/[\u4e00-\u9fff]/g) || []).length;
  return enWords + cjkChars;
}

/**
 * Parses Stirling-PDF style page range expressions (e.g. "1-20, 35, 50-80", "10-", "-15")
 * into a 1-indexed Set of allowed page numbers. Returns null when empty (meaning all pages).
 */
export function parsePageRanges(
  expr: string | undefined,
  totalPages: number
): Set<number> | null {
  const trimmed = (expr || "").trim();
  if (!trimmed || totalPages <= 0) return null;

  const allowed = new Set<number>();
  const parts = trimmed.split(/[,，;；]+/);
  for (const raw of parts) {
    const seg = raw.trim();
    if (!seg) continue;
    const rangeMatch = /^(\d*)\s*[-–—~]\s*(\d*)$/.exec(seg);
    if (rangeMatch) {
      const startRaw = rangeMatch[1] ? Number(rangeMatch[1]) : 1;
      const endRaw = rangeMatch[2] ? Number(rangeMatch[2]) : totalPages;
      if (!Number.isFinite(startRaw) || !Number.isFinite(endRaw)) continue;
      if (!rangeMatch[1] && !rangeMatch[2]) continue;
      const lo = Math.max(1, Math.min(startRaw, endRaw));
      const hi = Math.min(totalPages, Math.max(startRaw, endRaw));
      for (let p = lo; p <= hi; p++) allowed.add(p);
      continue;
    }
    if (/^\d+$/.test(seg)) {
      const p = Number(seg);
      if (p >= 1 && p <= totalPages) allowed.add(p);
    }
  }
  return allowed;
}

function collectRangeParagraphs(
  pageParagraphs: string[][],
  startPage: number,
  endPage: number,
  allowedPages?: Set<number> | null
): string[] {
  const out: string[] = [];
  for (let p = startPage; p <= endPage; p++) {
    if (allowedPages && !allowedPages.has(p)) continue;
    const list = pageParagraphs[p - 1] || [];
    for (const para of list) {
      if (para.trim()) out.push(para);
    }
  }
  return out;
}

export function splitPdfPagesIntoChapters(opts: {
  bookTitle: string;
  pageParagraphs: string[][];
  outline?: PdfOutlineEntry[];
  mode: PdfSplitMode;
  pagesPerChapter?: number;
  /** Structured blocks enable cross-page merging, artwork placement and clean headings. */
  richPages?: PdfPageBlock[][];
  imageUrls?: Record<string, string>;
  chapterOnlyTitles?: boolean;
  skipTrivialFrontMatter?: boolean;
  /** Optional Stirling-style page range filter, e.g. "12-45, 60-80". */
  pageRange?: string;
}): PdfChapterDraft[] {
  const totalPages =
    opts.richPages && opts.richPages.length > 0
      ? opts.richPages.length
      : opts.pageParagraphs.length;
  if (totalPages === 0) return [];

  const allowedPages = parsePageRanges(opts.pageRange, totalPages);
  if (allowedPages && allowedPages.size === 0) return [];

  const cleanTitle = opts.bookTitle.trim() || "Untitled PDF";
  const pagesPerChapter = Math.max(3, Math.min(100, opts.pagesPerChapter || 15));
  const useRich = Boolean(opts.richPages && opts.richPages.length > 0);

  const validOutline = (opts.outline || [])
    .filter((o) => o.title.trim().length > 0 && o.pageNumber >= 1 && o.pageNumber <= totalPages)
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .reduce<PdfOutlineEntry[]>((acc, entry) => {
      if (acc.length === 0 || acc[acc.length - 1].pageNumber !== entry.pageNumber) {
        acc.push({ title: entry.title.trim(), pageNumber: entry.pageNumber });
      }
      return acc;
    }, []);

  let effectiveMode: Exclude<PdfSplitMode, "auto"> =
    opts.mode === "auto"
      ? validOutline.length >= 2
        ? "outline"
        : totalPages <= 20
        ? "single"
        : "chunks"
      : opts.mode;

  if (effectiveMode === "outline" && validOutline.length < 2) {
    effectiveMode = totalPages <= 20 ? "single" : "chunks";
  }

  const blocksRange = (startPage: number, endPage: number): PdfPageBlock[] => {
    if (!opts.richPages) return [];
    const out: PdfPageBlock[] = [];
    for (let p = startPage; p <= endPage; p++) {
      if (allowedPages && !allowedPages.has(p)) continue;
      out.push(...(opts.richPages[p - 1] || []));
    }
    return out;
  };

  const makeChapter = (
    id: string,
    title: string,
    startPage: number,
    endPage: number,
    chapterTitleForMatch?: string,
    singleDoc = false
  ): PdfChapterDraft | null => {
    let actualStart = startPage;
    let actualEnd = endPage;
    if (allowedPages) {
      let first = 0;
      let last = 0;
      for (let p = startPage; p <= endPage; p++) {
        if (allowedPages.has(p)) {
          if (!first) first = p;
          last = p;
        }
      }
      if (!first) return null;
      actualStart = first;
      actualEnd = last;
    }

    const assembled = useRich
      ? assembleRichChapterWithExtras({
          blocks: blocksRange(startPage, endPage),
          chapterTitle: chapterTitleForMatch,
          singleDoc,
          imageUrls: opts.imageUrls,
        })
      : {
          paragraphs: collectRangeParagraphs(opts.pageParagraphs, startPage, endPage, allowedPages),
          extras: [] as Array<PdfParagraphExtra | undefined>,
        };
    const paragraphs = assembled.paragraphs;

    // A chapter must have real content (text or image), never a bare empty shell.
    const meaningful = paragraphs.filter((p) => !p.startsWith("[图片]") || p.length > 12);
    if (meaningful.length === 0) return null;
    if (paragraphs.length === 0) return null;
    const hasAnyExtra = assembled.extras.some(Boolean);
    return {
      id,
      title,
      startPage: actualStart,
      endPage: actualEnd,
      paragraphs,
      wordCount: countWords(paragraphs),
      ...(hasAnyExtra ? { paragraphExtras: assembled.extras } : {}),
    };
  };

  if (effectiveMode === "single") {
    const ch = makeChapter("ch-1", cleanTitle, 1, totalPages, undefined, true);
    return ch ? [ch] : [];
  }

  if (effectiveMode === "outline") {
    const chapters: PdfChapterDraft[] = [];

    if (validOutline[0].pageNumber > 1) {
      const frontEnd = validOutline[0].pageNumber - 1;
      // Skip trivial front matter (cover + contents) when requested and no substantive prose exists.
      let includeFront = true;
      if (opts.skipTrivialFrontMatter && useRich) {
        const frontBlocks = blocksRange(1, frontEnd).filter((b) => !b.skipInBody && b.kind !== "badge");
        const proseBlocks = frontBlocks.filter((b) => b.kind === "paragraph" || b.kind === "bullet");
        includeFront = proseBlocks.length > 0;
      }
      if (includeFront) {
        const fmTitle = opts.chapterOnlyTitles ? `${cleanTitle}（前言）` : `${cleanTitle} · Front Matter`;
        const ch = makeChapter("ch-0", fmTitle, 1, frontEnd, undefined, false);
        if (ch) chapters.push(ch);
      }
    }

    for (let i = 0; i < validOutline.length; i++) {
      const startPage = validOutline[i].pageNumber;
      const endPage = i + 1 < validOutline.length ? validOutline[i + 1].pageNumber - 1 : totalPages;
      if (endPage < startPage) continue;
      const outlineTitle = validOutline[i].title;
      const title = opts.chapterOnlyTitles ? outlineTitle : `${cleanTitle} · ${outlineTitle}`;
      const ch = makeChapter(`ch-${i + 1}`, title, startPage, endPage, outlineTitle, false);
      if (ch) chapters.push(ch);
    }

    return chapters;
  }

  // Chunked by fixed page count
  const chapters: PdfChapterDraft[] = [];
  let partIdx = 1;
  for (let start = 1; start <= totalPages; start += pagesPerChapter) {
    const end = Math.min(totalPages, start + pagesPerChapter - 1);
    const ch = makeChapter(`ch-${partIdx}`, `${cleanTitle}（第 ${start}–${end} 页）`, start, end, undefined, true);
    if (ch) chapters.push(ch);
    partIdx++;
  }
  return chapters;
}
