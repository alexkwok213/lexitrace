import { cleanRevisions } from "./reader-edits";
import type {
  ChapterEntry,
  DocContentType,
  DocumentItem,
  DocumentMeta,
  HighlightMark,
  InlineStyleSpan,
  PdfParagraphExtra,
  TableData,
} from "./types";
import { sanitizeHighlightMark } from "./highlight-marks";
import { normalizePublishedAt } from "./publish-date";

export const INDUSTRY_CATEGORIES = [
  "人工智能",
  "创业商业",
  "软件工程",
  "产品与增长",
  "学术研究",
  "科技产业",
  "人文思想",
  "其他",
] as const;

export type IndustryCategory = (typeof INDUSTRY_CATEGORIES)[number];

const CATEGORY_KEYWORDS: Record<Exclude<IndustryCategory, "其他">, string[]> = {
  创业商业: [
    "startup", "founder", "founders", "mvp", "product-market fit", "pmf", "pitch",
    "fundraising", "venture", "seed round", "series a", "valuation", "business model",
    "pricing", "go-to-market", "idea stage", "launch stage", "scale stage", "cofounder",
    "co-founder", "entrepreneur", "incubator", "yc ", "y combinator", "创业", "融资", "创始人",
  ],
  人工智能: [
    "ai", "llm", "llms", "agent", "agents", "agentic", "anthropic", "openai", "claude",
    "gpt", "model", "models", "prompt", "prompting", "inference", "transformer",
    "neural", "machine learning", "deep learning", "rag", "embedding", "embeddings",
    "context window", "token", "tokens", "fine-tuning", "finetuning", "multimodal",
    "copilot", "codex", "人工智能", "大模型", "智能体",
  ],
  软件工程: [
    "software", "engineering", "engineer", "engineers", "code", "coding", "developer",
    "developers", "pull request", "pull requests", "repo", "repository", "benchmark",
    "latency", "compiler", "runtime", "typescript", "javascript", "python", "backend",
    "api", "apis", "database", "testing", "debugging", "architecture", "deployment",
    "kubernetes", "ci/cd", "swe", "代码", "编程", "工程",
  ],
  产品与增长: [
    "product management", "product manager", "roadmap", "retention", "churn",
    "conversion", "onboarding", "growth", "activation", "funnel", "a/b test",
    "user research", "customer discovery", "ux", "ui design", "wireframe",
    "用户增长", "留存", "转化率", "产品",
  ],
  学术研究: [
    "abstract", "arxiv", "doi", "proceedings", "theorem", "proof", "hypothesis",
    "methodology", "experiment results", "citation", "et al", "university",
    "peer-reviewed", "ablation", "论文", "摘要", "实验",
  ],
  科技产业: [
    "apple", "google", "microsoft", "meta", "nvidia", "tesla", "samsung", "huawei",
    "chip", "chips", "semiconductor", "gpu", "nvlink", "iphone", "android",
    "smartphone", "ev ", "electric vehicle", "robotics", "robot", "hardware",
    "芯片", "半导体", "硬件",
  ],
  人文思想: [
    "philosophy", "philosophical", "stoic", "stoicism", "ethics", "moral", "history",
    "historian", "civilization", "literature", "poetry", "psychology", "happiness",
    "meaning of life", "philosopher", "哲学", "历史", "心理学", "人生",
  ],
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Pure local keyword-scoring category inference (no AI required, zero latency).
 * Title matches weigh 4x; phrase/word-boundary matches avoid false positives (e.g. "ai" inside "said").
 */
export function inferDocumentCategory(
  title: string,
  sampleText = "",
  fallback = "其他"
): string {
  const cleanTitle = normalizeTextSpaces(title).toLowerCase();
  const sample = normalizeTextSpaces(sampleText).slice(0, 12000).toLowerCase();
  let best = fallback;
  let bestScore = 0;

  for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    let score = 0;
    for (const kw of keywords) {
      const isAsciiWord = /^[a-z0-9][a-z0-9\s/+.-]*$/i.test(kw);
      const pattern = isAsciiWord
        ? new RegExp(`(?<![a-z0-9])${escapeRegExp(kw)}(?![a-z0-9])`, "g")
        : new RegExp(escapeRegExp(kw), "g");
      const inTitle = (cleanTitle.match(pattern) || []).length;
      // Reset lastIndex implicitly because match() creates fresh state per call, recreate regex for sample
      const inSample = (sample.match(pattern) || []).length;
      score += inTitle * 4 + Math.min(inSample, 25);
    }
    if (score > bestScore) {
      bestScore = score;
      best = cat;
    }
  }
  return bestScore >= 3 ? best : fallback;
}

const AUTO_TAG_CANDIDATES: Array<{ tag: string; words: string[] }> = [
  { tag: "创业", words: ["startup", "startups", "founder", "founders", "venture", "fundraising", "pmf", "创业", "创始人", "融资"] },
  { tag: "AI", words: ["ai", "claude", "openai", "anthropic", "llm", "llms", "agent", "agents", "agentic", "gpt", "人工智能", "大模型", "智能体"] },
  { tag: "产品", words: ["product", "mvp", "prototype", "prototyping", "roadmap", "customer discovery", "产品", "原型"] },
  { tag: "增长", words: ["growth", "scaling", "retention", "churn", "funnel", "scale stage", "增长", "规模化", "留存"] },
  { tag: "软件工程", words: ["software", "coding", "codebase", "developer", "engineering", "git", "编程", "代码", "软件"] },
  { tag: "效率", words: ["workflow", "automation", "productivity", "automate", "自动化", "效率"] },
  { tag: "管理", words: ["leadership", "management", "hiring", "team", "org", "团队", "管理", "招聘"] },
  { tag: "营销", words: ["marketing", "brand", "sales", "positioning", "demand", "营销", "品牌", "销售"] },
  { tag: "投资", words: ["investing", "investor", "investors", "valuation", "equity", "投资", "估值"] },
  { tag: "商业战略", words: ["business model", "strategy", "competitive", "moat", "market", "商业模式", "战略", "竞争"] },
];

/** Pure local tag suggestion (no AI): picks 2–3 clean topic tags from actual keyword evidence in title + body. */
export function inferAutoTags(title: string, sampleText: string, category?: string): string[] {
  const t = ` ${normalizeTextSpaces(title).toLowerCase()} `;
  const sample = ` ${normalizeTextSpaces(sampleText).slice(0, 20000).toLowerCase()} `;
  const scored: Array<{ tag: string; score: number }> = [];
  for (const c of AUTO_TAG_CANDIDATES) {
    let score = 0;
    for (const w of c.words) {
      const cleanW = w.trim();
      const isAscii = /^[a-z0-9][a-z0-9\s/-]*$/i.test(cleanW);
      const pat = isAscii
        ? new RegExp(`(?<![a-z0-9])${escapeRegExp(cleanW)}(?![a-z0-9])`, "g")
        : new RegExp(escapeRegExp(cleanW), "g");
      const inTitle = (t.match(pat) || []).length;
      const inSample = (sample.match(pat) || []).length;
      score += inTitle * 6 + Math.min(inSample, 30) * 0.5;
    }
    if (score >= 6) scored.push({ tag: c.tag, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const out: string[] = [];
  for (const s of scored) {
    if (out.includes(s.tag)) continue;
    out.push(s.tag);
    if (out.length >= 3) break;
  }
  return out;
}

/** Normalize Unicode non-breaking / narrow spaces and collapse whitespace for clean titles. */
export function normalizeTextSpaces(s: string): string {
  return (s || "")
    .replace(/[\u00a0\u202f\u2009\u200a\u2028\u2029]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PLACEHOLDER_TAGS = new Set([
  "pdf",
  "pdf 导入",
  "pdf导入",
  "导入",
  "未分类",
]);

/**
 * Sanitizes tags so pills never contain long book titles or junk defaults like "PDF".
 * Splits on Chinese/English commas, trims, enforces concise length, dedupes case-insensitively.
 */
export function cleanTags(input: string | string[] | undefined | null, maxTags = 6): string[] {
  if (!input) return [];
  const rawList = Array.isArray(input) ? input : input.split(/[,，、;；]/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (typeof item !== "string") continue;
    const t = normalizeTextSpaces(item).replace(/^#+/, "").trim();
    if (!t || t.length > 16 || PLACEHOLDER_TAGS.has(t.toLowerCase())) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= maxTags) break;
  }
  return out;
}

export function sanitizeDocumentMeta(raw: unknown): DocumentMeta {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const meta: DocumentMeta = {};
  if (typeof obj.pdfHash === "string" && /^[a-f0-9]{64}$/.test(obj.pdfHash)) meta.pdfHash = obj.pdfHash;
  if (typeof obj.pdfSourceHash === "string" && /^[a-f0-9]{64}$/.test(obj.pdfSourceHash)) meta.pdfSourceHash = obj.pdfSourceHash;
  for (const key of ["paragraphCount", "wordCount"] as const) {
    const n = obj[key];
    if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) meta[key] = n;
  }
  if (Array.isArray(obj.pdfPages) && obj.pdfPages.every(n => Number.isSafeInteger(n) && n > 0)) {
    meta.pdfPages = obj.pdfPages;
  }
  const history = cleanRevisions(obj.revisions);
  if (history) meta.revisions = history;
  if (typeof obj.htmlFileName === "string" && /\.html?$/i.test(obj.htmlFileName)) {
    meta.htmlFileName = obj.htmlFileName.slice(-255);
  }
  const publishedAt = normalizePublishedAt(obj.publishedAt);
  if (publishedAt) {
    meta.publishedAt = publishedAt;
  }
  if (typeof obj.cleanupVersion === "number" && Number.isSafeInteger(obj.cleanupVersion) && obj.cleanupVersion >= 0) {
    meta.cleanupVersion = obj.cleanupVersion;
  }
  if (obj.contentType === "book" || obj.contentType === "article") {
    meta.contentType = obj.contentType;
  }
  if (typeof obj.category === "string" && obj.category.trim()) {
    meta.category = obj.category.trim().slice(0, 24);
  }
  if (Array.isArray(obj.chapters)) {
    const chapters: ChapterEntry[] = [];
    const seenIdx = new Set<number>();
    for (const c of obj.chapters) {
      if (!c || typeof c !== "object") continue;
      const r = c as Record<string, unknown>;
      if (typeof r.title !== "string" || !r.title.trim()) continue;
      if (typeof r.paragraphIndex !== "number" || !Number.isInteger(r.paragraphIndex) || r.paragraphIndex < 0) {
        continue;
      }
      if (seenIdx.has(r.paragraphIndex)) continue;
      seenIdx.add(r.paragraphIndex);
      const entry: ChapterEntry = {
        title: normalizeTextSpaces(r.title),
        paragraphIndex: r.paragraphIndex,
        level: r.level === 2 ? 2 : 1,
      };
      if (typeof r.pageStart === "number" && Number.isFinite(r.pageStart)) entry.pageStart = r.pageStart;
      if (typeof r.pageEnd === "number" && Number.isFinite(r.pageEnd)) entry.pageEnd = r.pageEnd;
      chapters.push(entry);
    }
    chapters.sort((a, b) => a.paragraphIndex - b.paragraphIndex);
    if (chapters.length > 0) meta.chapters = chapters;
  }

  if (obj.inlineStyles && typeof obj.inlineStyles === "object" && !Array.isArray(obj.inlineStyles)) {
    const out: Record<number, InlineStyleSpan[]> = {};
    for (const [k, v] of Object.entries(obj.inlineStyles as Record<string, unknown>)) {
      const idx = Number(k);
      if (!Number.isInteger(idx) || idx < 0 || !Array.isArray(v)) continue;
      const spans: InlineStyleSpan[] = [];
      for (const s of v) {
        if (!s || typeof s !== "object") continue;
        const r = s as Record<string, unknown>;
        const start = Number(r.start), end = Number(r.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > 5000) continue;
        const b = r.bold === true, it = r.italic === true;
        if (!b && !it) continue;
        spans.push({ start: Math.floor(start), end: Math.floor(end), ...(b ? { bold: true } : {}), ...(it ? { italic: true } : {}) });
      }
      if (spans.length > 0 && spans.length <= 500) out[idx] = spans;
      if (Object.keys(out).length >= 5000) break;
    }
    if (Object.keys(out).length > 0) meta.inlineStyles = out;
  }

  if (obj.cards && typeof obj.cards === "object" && !Array.isArray(obj.cards)) {
    const cards: Record<number, true> = {};
    for (const [k, v] of Object.entries(obj.cards as Record<string, unknown>)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && v === true) cards[idx] = true;
      if (Object.keys(cards).length >= 5000) break;
    }
    if (Object.keys(cards).length > 0) meta.cards = cards;
  }

  if (obj.tables && typeof obj.tables === "object" && !Array.isArray(obj.tables)) {
    const tables: Record<number, TableData> = {};
    for (const [k, v] of Object.entries(obj.tables as Record<string, unknown>)) {
      const idx = Number(k);
      if (!Number.isInteger(idx) || idx < 0 || !v || typeof v !== "object") continue;
      const t = v as Record<string, unknown>;
      if (!Array.isArray(t.headers) || !Array.isArray(t.rows)) continue;
      const headers = t.headers.map((h) => String(h ?? "").slice(0, 300));
      if (headers.length < 1 || headers.length > 12) continue;
      const rows: string[][] = [];
      for (const r of t.rows.slice(0, 200)) {
        if (!Array.isArray(r)) continue;
        const row = r.slice(0, headers.length).map((c) => String(c ?? "").slice(0, 600));
        while (row.length < headers.length) row.push("");
        rows.push(row);
      }
      tables[idx] = { headers, rows };
      if (Object.keys(tables).length >= 1000) break;
    }
    if (Object.keys(tables).length > 0) meta.tables = tables;
  }

  if (
    obj.highlightMarks &&
    typeof obj.highlightMarks === "object" &&
    !Array.isArray(obj.highlightMarks)
  ) {
    const marks: Record<string, HighlightMark> = {};
    for (const [k, v] of Object.entries(obj.highlightMarks as Record<string, unknown>)) {
      if (typeof k !== "string" || !k || k.length > 120) continue;
      const clean = sanitizeHighlightMark(v);
      if (clean) marks[k] = clean;
      if (Object.keys(marks).length >= 5000) break;
    }
    if (Object.keys(marks).length > 0) meta.highlightMarks = marks;
  }
  return meta;
}

export function getDocContentType(doc: Pick<DocumentItem, "meta" | "kind">): DocContentType {
  if (doc.meta?.contentType === "book") return "book";
  return "article";
}

export function getDocCategory(
  doc: Pick<DocumentItem, "title" | "paragraphs" | "meta" | "author">
): string {
  if (doc.meta?.category && doc.meta.category !== "其他") return doc.meta.category;
  const sample = (doc.paragraphs || []).slice(0, 40).join(" ");
  return inferDocumentCategory(doc.title, sample, doc.meta?.category || "其他");
}

const PLACEHOLDER_AUTHORS = new Set([
  "pdf 导入",
  "pdf导入",
  "导入",
  "个人笔记",
  "本地 markdown",
]);

export function getValidAuthor(doc: Pick<DocumentItem, "author">): string {
  const a = (doc.author || "").trim();
  if (!a || PLACEHOLDER_AUTHORS.has(a.toLowerCase())) return "";
  if (/^本地文件[:：]/.test(a)) return "";
  return a;
}

/** Clean card subtitle: never repeats book title + page range + "PDF 导入" clutter. */
export function getCleanCardSubtitle(doc: DocumentItem): string {
  const author = getValidAuthor(doc);
  if (getDocContentType(doc) === "book") return author;
  if (author) return author;
  const sub = (doc.subtitle || "").trim();
  if (
    !sub ||
    sub === doc.title ||
    /^本地文件[:：]/.test(sub) ||
    /第\s*\d+\s*[–—-]\s*\d+\s*页/.test(sub) ||
    sub.length > 64
  ) {
    return "";
  }
  return sub;
}

export function formatImportTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

export interface TocItem {
  title: string;
  paragraphIndex: number;
  level: 1 | 2;
  pageStart?: number;
  pageEnd?: number;
}

function headingLevelOf(para: string): 0 | 1 | 2 {
  if (para.startsWith("# ")) return 1;
  if (para.startsWith("## ")) return 2;
  return 0;
}

/**
 * Extracts chapter/section table of contents for a document.
 * Uses explicit meta.chapters for books when present; otherwise derives from # / ## headings.
 * Returns [] when fewer than 2 meaningful entries exist.
 */
const SYNTHETIC_CHUNK_TITLE_RE =
  /(?:[（(]\s*第\s*\d+\s*[–—-]\s*\d+\s*页\s*[）)]|^PDF\s*第\s*\d+\s*[–—-]\s*\d+\s*页)$/i;

const FRONT_MATTER_NOISE_RE = /^(?:目录|contents|table of contents|封面|cover|版权信息|copyright)$/i;

function normalizeTocKey(raw: string): string {
  return normalizeTextSpaces(raw)
    .replace(/^#{1,3}\s+/, "")
    .replace(/^(?:\d+[.、)\s]+|[IVXLC]+[.、)\s]+)/i, "")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[\s·•:：\-–—]+/g, " ")
    .trim()
    .toLowerCase();
}

function isSyntheticChunkTitle(title: string): boolean {
  return SYNTHETIC_CHUNK_TITLE_RE.test(normalizeTextSpaces(title));
}

function recoverRealTocFromSyntheticChunks(
  paras: string[],
  valid: TocItem[],
  pdfPages?: number[]
): TocItem[] | null {
  const l1 = valid.filter((c) => c.level === 1);
  if (l1.length < 2) return null;
  const syntheticCount = l1.filter((c) => isSyntheticChunkTitle(c.title)).length;
  if (syntheticCount / l1.length < 0.7) return null;

  const pageForPara = (idx: number): number | undefined => {
    const exact = pdfPages?.[idx];
    if (typeof exact === "number" && exact >= 1) return exact;
    let fallback: number | undefined;
    for (const c of l1) {
      if (c.paragraphIndex <= idx && typeof c.pageStart === "number") {
        fallback = c.pageStart;
      } else if (c.paragraphIndex > idx) {
        break;
      }
    }
    return fallback;
  };

  // 1. Detect an embedded printed TOC block near the start of the book (e.g. `## 目录` + list of chapter titles)
  let tocHeaderIdx = -1;
  const headerScanLimit = Math.min(40, paras.length);
  for (let i = 0; i < headerScanLimit; i++) {
    const plain = normalizeTextSpaces((paras[i] || "").replace(/^#{1,3}\s+/, ""));
    if (/^(?:目录|contents|table of contents)$/i.test(plain)) {
      tocHeaderIdx = i;
      break;
    }
  }

  let tocEndIdx = -1;
  const printedTocEntries: { title: string; key: string }[] = [];
  const seenPrintedKeys = new Set<string>();
  if (tocHeaderIdx >= 0) {
    const maxEnd = Math.min(paras.length, tocHeaderIdx + 320);
    for (let i = tocHeaderIdx + 1; i < maxEnd; i++) {
      const raw = (paras[i] || "").trim();
      if (!raw) continue;
      if (raw.startsWith("[图片]") || raw.startsWith("[表格]") || raw.startsWith("[代码块]")) continue;
      const plain = normalizeTextSpaces(raw.replace(/^#{1,3}\s+/, ""));
      if (!plain) continue;
      if (isSyntheticChunkTitle(plain)) continue;
      // Stop when hitting real narrative prose (long paragraph, sentence ending in punctuation, or multi-sentence prose)
      const sentenceEnds = (plain.match(/[.!?。！？](?:\s|$)/g) || []).length;
      const endsWithSentencePunct = /[.!?。！？]$/.test(plain);
      const wordCount = plain.split(/\s+/).filter(Boolean).length;
      if (
        plain.length > 115 ||
        (plain.length > 65 && sentenceEnds >= 2) ||
        (endsWithSentencePunct && (plain.length >= 45 || wordCount >= 9))
      ) {
        break;
      }
      const key = normalizeTocKey(plain);
      // If we hit a title already listed in the printed TOC, the real chapter body has started.
      if (printedTocEntries.length >= 2 && key.length >= 4 && seenPrintedKeys.has(key)) {
        break;
      }
      tocEndIdx = i;
      if (key.length >= 2 && !FRONT_MATTER_NOISE_RE.test(key)) {
        printedTocEntries.push({ title: plain, key });
        seenPrintedKeys.add(key);
      }
    }
  }

  const matchedByPara = new Map<number, TocItem>();
  const addEntry = (idx: number, title: string) => {
    if (idx < 0 || idx >= paras.length) return;
    if (tocHeaderIdx >= 0 && idx >= tocHeaderIdx && idx <= tocEndIdx) return;
    if (matchedByPara.has(idx)) return;
    const clean = normalizeTextSpaces(title.replace(/^#{1,3}\s+/, ""));
    if (!clean || isSyntheticChunkTitle(clean)) return;
    const key = normalizeTocKey(clean);
    if (!key || FRONT_MATTER_NOISE_RE.test(key)) return;
    matchedByPara.set(idx, {
      title: clean,
      paragraphIndex: idx,
      level: 1,
      pageStart: pageForPara(idx),
    });
  };

  // 2. Match printed TOC entries sequentially against short standalone paragraphs in the body
  if (printedTocEntries.length >= 2) {
    let cursor = Math.max(0, tocEndIdx + 1);
    for (const entry of printedTocEntries) {
      for (let i = cursor; i < paras.length; i++) {
        const raw = (paras[i] || "").trim();
        if (!raw || raw.startsWith("[图片]") || raw.startsWith("[表格]") || raw.startsWith("[代码块]")) {
          continue;
        }
        const plain = normalizeTextSpaces(raw.replace(/^#{1,3}\s+/, ""));
        if (plain.length < 2 || plain.length > 130 || isSyntheticChunkTitle(plain)) continue;
        const pKey = normalizeTocKey(plain);
        if (
          pKey === entry.key ||
          (entry.key.length >= 6 && pKey.length >= 6 && (pKey.includes(entry.key) || entry.key.includes(pKey)))
        ) {
          addEntry(i, entry.title);
          cursor = i + 1;
          break;
        }
      }
    }
  }

  // 3. Also include genuine markdown headings (## / ###) and non-synthetic level-2 entries outside the TOC block
  for (const c of valid) {
    if (c.level === 2) addEntry(c.paragraphIndex, c.title);
  }
  for (let i = Math.max(0, tocEndIdx + 1); i < paras.length; i++) {
    const raw = (paras[i] || "").trim();
    if (raw.startsWith("## ") || raw.startsWith("### ")) {
      addEntry(i, raw);
    }
  }

  const recovered = Array.from(matchedByPara.values()).sort(
    (a, b) => a.paragraphIndex - b.paragraphIndex
  );
  // Deduplicate adjacent entries with identical normalized titles within 2 paragraphs
  const deduped: TocItem[] = [];
  for (const item of recovered) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      item.paragraphIndex - prev.paragraphIndex <= 2 &&
      normalizeTocKey(prev.title) === normalizeTocKey(item.title)
    ) {
      continue;
    }
    deduped.push(item);
  }

  return deduped.length >= 2 ? deduped : null;
}

function isPredominantlyLatin(title: string): boolean {
  const latin = (title.match(/[A-Za-z]/g) || []).length;
  const cjk = (title.match(/[\u4e00-\u9fff]/g) || []).length;
  return latin >= 3 && latin >= cjk * 2;
}

function isPredominantlyCjk(title: string): boolean {
  const latin = (title.match(/[A-Za-z]/g) || []).length;
  const cjk = (title.match(/[\u4e00-\u9fff]/g) || []).length;
  return cjk >= 2 && cjk >= latin * 2;
}

/**
 * In bilingual books, every English chapter heading is often immediately followed by its
 * Chinese translation heading. Keep only the English heading in the sidebar TOC so the
 * TOC stays concise and matches the original English outline (body text stays untouched).
 */
function collapseAdjacentBilingualTocPairs(items: TocItem[], paras: string[]): TocItem[] {
  const out: TocItem[] = [];
  for (const item of items) {
    const prev = out[out.length - 1];
    if (prev && isPredominantlyLatin(prev.title) && isPredominantlyCjk(item.title)) {
      const gap = item.paragraphIndex - prev.paragraphIndex;
      if (gap === 1) continue;
      if (gap === 2) {
        const between = (paras[prev.paragraphIndex + 1] || "").trim();
        if (!between || between.startsWith("[图片]")) continue;
      }
    }
    out.push(item);
  }
  return out;
}

export function extractDocToc(
  doc: Pick<DocumentItem, "title" | "paragraphs" | "meta">
): TocItem[] {
  const paras = doc.paragraphs || [];
  const sanitized = sanitizeDocumentMeta(doc.meta || {});
  const explicit = sanitized.chapters;
  if (explicit && explicit.length > 0) {
    const valid = explicit
      .filter((c) => c.paragraphIndex < paras.length)
      .map((c) => ({
        title: c.title,
        paragraphIndex: c.paragraphIndex,
        level: (c.level === 2 ? 2 : 1) as 1 | 2,
        pageStart: c.pageStart,
        pageEnd: c.pageEnd,
      }));
    if (valid.length >= 2) {
      const recovered = recoverRealTocFromSyntheticChunks(paras, valid, sanitized.pdfPages);
      const base = recovered || valid;
      const collapsed = collapseAdjacentBilingualTocPairs(base, paras);
      return collapsed.length >= 2 ? collapsed : base;
    }
  }

  const items: TocItem[] = [];
  const docTitleKey = normalizeTextSpaces(doc.title || "").toLowerCase();
  for (let i = 0; i < paras.length; i++) {
    const lv = headingLevelOf(paras[i] || "");
    if (lv === 0) continue;
    const title = normalizeTextSpaces(paras[i].replace(/^#{1,2}\s+/, ""));
    if (!title) continue;
    // Skip a leading H1 that simply repeats the document title at the very top.
    if (i < 3 && lv === 1 && docTitleKey && title.toLowerCase() === docTitleKey) continue;
    items.push({ title, paragraphIndex: i, level: lv });
  }
  const collapsed = collapseAdjacentBilingualTocPairs(items, paras);
  return collapsed.length >= 2 ? collapsed : [];
}

export interface BookChapterInput {
  title: string;
  startPage: number;
  endPage: number;
  paragraphs: string[];
  paragraphExtras?: Array<PdfParagraphExtra | undefined>;
}

/**
 * Combines selected PDF chapter drafts into ONE book DocumentItem with structured chapter
 * navigation metadata. Preserves illustrations and inline headings; never repeats chapter titles.
 */
export function buildBookFromChapterDrafts(opts: {
  bookTitle: string;
  author?: string;
  publishedAt?: string;
  tags?: string | string[];
  category?: string;
  chapters: BookChapterInput[];
  id?: string;
  nowIso?: string;
}): DocumentItem {
  const nowIso = opts.nowIso || new Date().toISOString();
  const cleanTitle = normalizeTextSpaces(opts.bookTitle) || "未命名书籍";
  const validChapters = opts.chapters.filter((c) => Array.isArray(c.paragraphs) && c.paragraphs.length > 0);

  const merged: string[] = [];
  const chaptersMeta: ChapterEntry[] = [];
  const pdfPages: number[] = [];
  const inlineStylesMeta: Record<number, InlineStyleSpan[]> = {};
  const cardsMeta: Record<number, true> = {};
  const tablesMeta: Record<number, TableData> = {};
  const isSimilarTitle = (a: string, b: string) =>
    normalizeTextSpaces(a).toLowerCase() === normalizeTextSpaces(b).toLowerCase();

  for (const ch of validChapters) {
    const chTitle = normalizeTextSpaces(ch.title) || `第 ${ch.startPage} 页`;
    const chapterStartIdx = merged.length;
    merged.push(`# ${chTitle}`);
    pdfPages.push(ch.startPage);
    chaptersMeta.push({
      title: chTitle,
      level: 1,
      paragraphIndex: chapterStartIdx,
      pageStart: ch.startPage,
      pageEnd: ch.endPage,
    });

    ch.paragraphs.forEach((rawPara, idxInCh) => {
      if (typeof rawPara !== "string" || !rawPara.trim()) return;
      const para = rawPara.trim() === rawPara ? rawPara : rawPara;
      const plainText = para.replace(/^#{1,3}\s+/, "").trim();
      // Skip duplicate chapter-title heading/line if the chapter draft included it.
      if (idxInCh < 3 && isSimilarTitle(plainText, chTitle)) return;

      const headingLv = headingLevelOf(para);
      if (headingLv === 2) {
        chaptersMeta.push({
          title: normalizeTextSpaces(plainText),
          level: 2,
          paragraphIndex: merged.length,
        });
      }
      const finalIdx = merged.length;
      merged.push(para);
      const extra = ch.paragraphExtras?.[idxInCh];
      pdfPages.push(extra?.pdfPage ?? ch.startPage);
      if (extra) {
        if (extra.table) {
          tablesMeta[finalIdx] = extra.table;
        } else {
          if (extra.card) cardsMeta[finalIdx] = true;
          if (extra.runs && extra.runs.length > 0) {
            const valid = extra.runs
              .map((r) => ({
                start: Math.max(0, Math.min(para.length, Math.floor(r.start))),
                end: Math.max(0, Math.min(para.length, Math.floor(r.end))),
                ...(r.bold ? { bold: true } : {}),
                ...(r.italic ? { italic: true } : {}),
              }))
              .filter((r) => r.end - r.start >= 1);
            if (valid.length > 0) inlineStylesMeta[finalIdx] = valid;
          }
        }
      }
    });
  }

  const sample = merged.filter((p) => !p.startsWith("[图片]")).slice(0, 50).join(" ");
  const category =
    opts.category && opts.category !== "auto"
      ? opts.category
      : inferDocumentCategory(cleanTitle, sample, "其他");
  const tags = cleanTags(opts.tags);
  const author = (opts.author || "").trim();

  const publishedAt = normalizePublishedAt(opts.publishedAt);

  return {
    id: opts.id || `doc-book-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    subtitle: undefined,
    author: author || undefined,
    kind: "article",
    status: "unread",
    bookmarked: false,
    tags,
    paragraphs: merged,
    meta: {
      contentType: "book",
      category,
      ...(publishedAt ? { publishedAt } : {}),
      chapters: chaptersMeta,
      pdfPages,
      ...(Object.keys(inlineStylesMeta).length > 0 ? { inlineStyles: inlineStylesMeta } : {}),
      ...(Object.keys(cardsMeta).length > 0 ? { cards: cardsMeta } : {}),
      ...(Object.keys(tablesMeta).length > 0 ? { tables: tablesMeta } : {}),
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Merges existing fragmented chapter documents into a single book DocumentItem.
 * Returns paraOffsetByDocId so highlights / lookup / chats belonging to the old child docs
 * can be remapped to their exact paragraph positions inside the merged book.
 */
export function mergeDocsIntoBook(opts: {
  sourceDocs: DocumentItem[];
  title: string;
  author?: string;
  category?: string;
  tags?: string | string[];
  id?: string;
  nowIso?: string;
}): {
  book: DocumentItem;
  removedDocIds: string[];
  paraIndexMapByDocId: Record<string, number[]>;
} {
  const nowIso = opts.nowIso || new Date().toISOString();
  const source = opts.sourceDocs;
  const parseStartPage = (d: DocumentItem, fallback: number) => {
    const m = (d.subtitle || "").match(/第\s*(\d+)\s*[–—-]/);
    return m ? Number(m[1]) : fallback;
  };
  const ordered = [...source].sort((a, b) => parseStartPage(a, 1) - parseStartPage(b, 1));

  const merged: string[] = [];
  const chaptersMeta: ChapterEntry[] = [];
  const paraIndexMapByDocId: Record<string, number[]> = {};

  for (const doc of ordered) {
    const chTitle = normalizeTextSpaces(doc.title);
    const chapterStartIdx = merged.length;
    merged.push(`# ${chTitle}`);
    const pagesMatch = (doc.subtitle || "").match(/第\s*(\d+)\s*[–—-]\s*(\d+)\s*页/);
    const chEntry: ChapterEntry = {
      title: chTitle,
      level: 1,
      paragraphIndex: chapterStartIdx,
    };
    if (pagesMatch) {
      chEntry.pageStart = Number(pagesMatch[1]);
      chEntry.pageEnd = Number(pagesMatch[2]);
    }
    chaptersMeta.push(chEntry);

    // Exact old paragraph index -> new paragraph index mapping (skipped lines snap to next kept line).
    const rawMap: number[] = new Array((doc.paragraphs || []).length).fill(-1);
    for (let oldIdx = 0; oldIdx < (doc.paragraphs || []).length; oldIdx++) {
      const para = doc.paragraphs[oldIdx];
      if (typeof para !== "string" || !para.trim()) continue;
      const plainText = para.replace(/^#{1,3}\s+/, "").trim();
      const isDupHeading =
        normalizeTextSpaces(plainText).toLowerCase() === chTitle.toLowerCase() &&
        headingLevelOf(para) > 0;
      if (isDupHeading) {
        if (rawMap[oldIdx] === -1) rawMap[oldIdx] = chapterStartIdx;
        continue;
      }
      rawMap[oldIdx] = merged.length;
      if (para.startsWith("## ")) {
        chaptersMeta.push({
          title: normalizeTextSpaces(plainText),
          level: 2,
          paragraphIndex: merged.length,
        });
      }
      merged.push(para);
    }
    // Fill any skipped (-1) entries with the nearest following mapped index (or chapter start).
    let nextKnown = chapterStartIdx;
    for (let k = rawMap.length - 1; k >= 0; k--) {
      if (rawMap[k] === -1) rawMap[k] = nextKnown;
      else nextKnown = rawMap[k];
    }
    paraIndexMapByDocId[doc.id] = rawMap;
  }

  const createdAts = source.map((d) => Date.parse(d.createdAt)).filter(Number.isFinite);
  const earliestCreated = createdAts.length > 0 ? new Date(Math.min(...createdAts)).toISOString() : nowIso;
  const sample = merged.filter((p) => !p.startsWith("[图片]")).slice(0, 50).join(" ");
  const title = normalizeTextSpaces(opts.title);
  const category =
    opts.category && opts.category !== "auto"
      ? opts.category
      : inferDocumentCategory(title, sample, "其他");

  const inheritedTags = cleanTags(
    opts.tags !== undefined ? opts.tags : source.flatMap((d) => d.tags || [])
  );

  const book: DocumentItem = {
    id: opts.id || `doc-book-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    subtitle: undefined,
    author: (opts.author || "").trim() || undefined,
    kind: "article",
    status: "reading",
    bookmarked: source.some((d) => d.bookmarked),
    tags: inheritedTags,
    paragraphs: merged,
    meta: {
      contentType: "book",
      category,
      chapters: chaptersMeta,
    },
    createdAt: earliestCreated,
    updatedAt: nowIso,
  };

  return {
    book,
    removedDocIds: source.map((d) => d.id),
    paraIndexMapByDocId,
  };
}
