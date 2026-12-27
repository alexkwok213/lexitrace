const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const MIN_YEAR = 1400;
const MAX_YEAR = 2100;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function validYmd(year: number, month?: number, day?: number): string | undefined {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) return undefined;
  if (month === undefined) return String(year);
  if (!Number.isInteger(month) || month < 1 || month > 12) return undefined;
  if (day === undefined) return `${year}-${pad2(month)}`;
  if (!Number.isInteger(day) || day < 1 || day > 31) return undefined;
  // Validate actual calendar date (e.g. reject Feb 30).
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return undefined;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Normalizes a publication date string into `"YYYY-MM-DD"`, `"YYYY-MM"`, or `"YYYY"`.
 * Accepts ISO timestamps, slash/dot dates, English/Chinese dates, and PDF `D:YYYYMMDD...` strings.
 */
export function normalizePublishedAt(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  let s = raw.replace(/\s+/g, " ").trim();
  if (!s || s.length > 80) return undefined;

  // Strip common leading labels like "Published on ", "Posted ", "发布于 ", "日期：".
  s = s.replace(
    /^(?:published(?:\s+on)?|posted(?:\s+on)?|updated(?:\s+on)?|date|release\s+date|发布(?:于|日期|时间)?|发表于|日期|出版(?:时间|日期)?)\s*[:：-]?\s*/i,
    ""
  ).trim();
  if (!s) return undefined;

  // PDF date format: D:20261211083000Z or D:20261211+08'00'
  const pdfDate = s.match(/^D:(\d{4})(\d{2})?(\d{2})?/);
  if (pdfDate) {
    const y = Number(pdfDate[1]);
    const m = pdfDate[2] ? Number(pdfDate[2]) : undefined;
    const d = pdfDate[3] ? Number(pdfDate[3]) : undefined;
    return validYmd(y, m, d) || validYmd(y, m) || validYmd(y);
  }

  // ISO or YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD (with optional time)
  const ymd = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?(?:[T\s]\d{1,2}:\d{2}.*)?$/);
  if (ymd) {
    return validYmd(Number(ymd[1]), Number(ymd[2]), ymd[3] ? Number(ymd[3]) : undefined);
  }

  // Chinese date: 2026年12月11日 / 2026年12月 / 2026年
  const zh = s.match(/^(\d{4})\s*年(?:\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*[日号]?)?)?$/);
  if (zh) {
    return validYmd(Number(zh[1]), zh[2] ? Number(zh[2]) : undefined, zh[3] ? Number(zh[3]) : undefined);
  }

  // English Month DD, YYYY (e.g. "December 11, 2026", "Dec. 11, 2026", "Dec 11 2026")
  const mdy = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?:[\s,]+.*)?$/i);
  if (mdy) {
    const month = MONTHS[mdy[1].toLowerCase()];
    if (month) return validYmd(Number(mdy[3]), month, Number(mdy[2]));
  }

  // English DD Month YYYY (e.g. "11 December 2026", "11 Dec 2026")
  const dmy = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})(?:[\s,]+.*)?$/i);
  if (dmy) {
    const month = MONTHS[dmy[2].toLowerCase()];
    if (month) return validYmd(Number(dmy[3]), month, Number(dmy[1]));
  }

  // English Month YYYY (e.g. "December 2026", "Dec 2026")
  const my = s.match(/^([a-z]{3,9})\.?,?\s+(\d{4})$/i);
  if (my) {
    const month = MONTHS[my[1].toLowerCase()];
    if (month) return validYmd(Number(my[2]), month);
  }

  // Year only: "2024"
  const yearOnly = s.match(/^(\d{4})$/);
  if (yearOnly) {
    return validYmd(Number(yearOnly[1]));
  }

  return undefined;
}

export function formatPublishedAt(publishedAt?: string): string {
  const norm = normalizePublishedAt(publishedAt);
  return norm || "";
}

export function parsePdfMetadataDate(raw: unknown): string | undefined {
  return normalizePublishedAt(raw);
}

/** Extracts YYYY-MM-DD or YYYY-MM from blog/news URLs like `/2026/12/11/slug` or `/2026-12-11-slug`. */
export function extractPublishedDateFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const { pathname } = new URL(url);
    const slashFull = pathname.match(/\/((?:19|20)\d{2})\/(0?[1-9]|1[0-2])\/(0?[1-9]|[12]\d|3[01])(?:\/|$)/);
    if (slashFull) {
      return validYmd(Number(slashFull[1]), Number(slashFull[2]), Number(slashFull[3]));
    }
    const dashFull = pathname.match(/(?:^|[/._-])((?:19|20)\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:$|[/._-])/);
    if (dashFull) {
      return validYmd(Number(dashFull[1]), Number(dashFull[2]), Number(dashFull[3]));
    }
    const slashYm = pathname.match(/\/((?:19|20)\d{2})\/(0?[1-9]|1[0-2])(?:\/|$)/);
    if (slashYm) {
      return validYmd(Number(slashYm[1]), Number(slashYm[2]));
    }
  } catch {
    /* ignore invalid URL */
  }
  return undefined;
}

function stripHeading(p: string): string {
  return p.replace(/^#{1,3}\s+/, "").trim();
}

const STANDALONE_ENGLISH_DATE_RE =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+((?:19|20)\d{2})\b/i;

const STANDALONE_DMY_DATE_RE =
  /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?,?\s+((?:19|20)\d{2})\b/i;

const STANDALONE_ISO_DATE_RE = /\b((?:19|20)\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/;
const STANDALONE_ZH_DATE_RE = /((?:19|20)\d{2})\s*年\s*(0?[1-9]|1[0-2])\s*月(?:\s*(0?[1-9]|[12]\d|3[01])\s*[日号]?)?/;

function extractDateFromShortLine(line: string): string | undefined {
  const direct = normalizePublishedAt(line);
  if (direct && direct.length >= 7) return direct;

  const iso = line.match(STANDALONE_ISO_DATE_RE);
  if (iso) return validYmd(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const zh = line.match(STANDALONE_ZH_DATE_RE);
  if (zh) return validYmd(Number(zh[1]), Number(zh[2]), zh[3] ? Number(zh[3]) : undefined);

  const mdy = line.match(STANDALONE_ENGLISH_DATE_RE);
  if (mdy) {
    const m = MONTHS[mdy[1].toLowerCase()];
    if (m) return validYmd(Number(mdy[3]), m, Number(mdy[2]));
  }

  const dmy = line.match(STANDALONE_DMY_DATE_RE);
  if (dmy) {
    const m = MONTHS[dmy[2].toLowerCase()];
    if (m) return validYmd(Number(dmy[3]), m, Number(dmy[1]));
  }

  return undefined;
}

/**
 * Extracts publication date from leading paragraphs of a web article or front matter of a PDF.
 * - `mode: "web"`: inspects only short byline/date lines near the top (never prose sentences).
 * - `mode: "pdf"`: looks for arXiv IDs, explicit copyright/edition lines, and paper cover dates.
 */
export function extractPublishedDateFromParagraphs(
  paragraphs: string[],
  options: { mode: "web" | "pdf" } = { mode: "web" }
): string | undefined {
  if (!Array.isArray(paragraphs) || paragraphs.length === 0) return undefined;

  if (options.mode === "web") {
    let checked = 0;
    for (const raw of paragraphs) {
      if (!raw || raw.startsWith("[图片]") || raw.startsWith("[代码块]") || raw.startsWith("[表格]")) continue;
      checked++;
      if (checked > 8) break;
      const line = stripHeading(raw);
      // Only accept short metadata/byline lines, never full body sentences.
      if (!line || line.length > 85) continue;
      if (/[.!?。！？]$/.test(line) && line.length > 35) continue;
      const found = extractDateFromShortLine(line);
      if (found) return found;
    }
    return undefined;
  }

  // PDF mode: scan first ~30 non-media paragraphs (cover + copyright page).
  const front: string[] = [];
  for (const raw of paragraphs) {
    if (!raw || raw.startsWith("[图片]") || raw.startsWith("[代码块]") || raw.startsWith("[表格]")) continue;
    front.push(stripHeading(raw));
    if (front.length >= 30) break;
  }

  // 1. arXiv identifier (e.g. arXiv:2503.12345 -> 2025-03)
  for (const line of front.slice(0, 12)) {
    const arxiv = line.match(/\barXiv\s*:\s*(\d{2})(0[1-9]|1[0-2])\.\d{4,5}/i);
    if (arxiv) {
      const year = 2000 + Number(arxiv[1]);
      const month = Number(arxiv[2]);
      const d = validYmd(year, month);
      if (d) return d;
    }
  }

  // 2. Explicit Chinese edition / publication date (e.g. "2024年3月第1版", "出版时间：2023年10月")
  for (const line of front) {
    const zhPub = line.match(/(?:出版(?:时间|日期)?\s*[:：]?\s*|第\s*\d+\s*版.*?|版\s*次\s*[:：]?\s*)((?:19|20)\d{2})\s*年\s*(0?[1-9]|1[0-2])\s*月(?:\s*(0?[1-9]|[12]\d|3[01])\s*日)?/);
    if (zhPub) {
      const d = validYmd(Number(zhPub[1]), Number(zhPub[2]), zhPub[3] ? Number(zhPub[3]) : undefined);
      if (d) return d;
    }
    const zhEdition = line.match(/((?:19|20)\d{2})\s*年\s*(0?[1-9]|1[0-2])\s*月\s*第\s*\d+\s*版/);
    if (zhEdition) {
      const d = validYmd(Number(zhEdition[1]), Number(zhEdition[2]));
      if (d) return d;
    }
  }

  // 3. Explicit English copyright / publication year (prefer latest year on copyright line)
  for (const line of front) {
    if (/(?:copyright|©|\(c\)|first\s+published|published\s+in)/i.test(line)) {
      const exact = extractDateFromShortLine(line);
      if (exact) return exact;
      const years = [...line.matchAll(/\b((?:18|19|20)\d{2})\b/g)]
        .map((m) => Number(m[1]))
        .filter((y) => y >= 1800 && y <= MAX_YEAR);
      if (years.length > 0) {
        return String(Math.max(...years));
      }
    }
  }

  // 4. Standalone paper/report date on first page (first 10 lines)
  for (const line of front.slice(0, 10)) {
    if (line.length > 65) continue;
    const found = extractDateFromShortLine(line);
    if (found) return found;
  }

  return undefined;
}
