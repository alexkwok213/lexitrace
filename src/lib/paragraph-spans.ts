import { resolveHighlightSpan } from "./anchors";
import type {
  GuideAdvancedWord,
  GuideDiscourseMarker,
  GuidePhraseAnnotation,
  HighlightItem,
  HighlightMark,
  InlineStyleSpan,
} from "./types";

export interface ParagraphWordToken {
  text: string;
  start: number;
  end: number;
  isWord: boolean;
  cleanWord: string;
  wordHighlight?: HighlightItem;
  guidePhrase?: GuidePhraseAnnotation;
  discourseMarker?: GuideDiscourseMarker;
  advancedWord?: GuideAdvancedWord;
  bold?: boolean;
  italic?: boolean;
}

export interface ParagraphOuterSegment {
  start: number;
  end: number;
  sentenceHighlight?: HighlightItem;
  mark?: HighlightMark;
  isEndOfNotedSentence: boolean;
  tokens: ParagraphWordToken[];
}

export interface BuildParagraphSegmentsOptions {
  sentenceHighlights: HighlightItem[];
  wordHighlights: HighlightItem[];
  guidePhrases?: GuidePhraseAnnotation[];
  discourseMarkers?: GuideDiscourseMarker[];
  advancedWords?: GuideAdvancedWord[];
  inlineStyles?: InlineStyleSpan[];
  highlightMarks?: Record<string, HighlightMark>;
  stripQuotePrefix?: boolean;
  showMarks?: boolean;
}

const WORD_RE = /([A-Za-z][A-Za-z'-]*)/g;
const ASCII_LETTER_RE = /[A-Za-z]/;
const WORD_CHAR_RE = /[A-Za-z'-]/;

function cleanWordToken(raw: string): string {
  return raw.replace(/^['-]+|['-]+$/g, "").toLowerCase();
}

function getInlineFlags(
  start: number,
  end: number,
  inlineStyles?: InlineStyleSpan[]
): { bold?: boolean; italic?: boolean } {
  if (!inlineStyles || inlineStyles.length === 0) return {};
  let bold = false;
  let italic = false;
  for (const span of inlineStyles) {
    if (span.start < end && span.end > start) {
      if (span.bold) bold = true;
      if (span.italic) italic = true;
    }
  }
  return {
    ...(bold ? { bold: true } : {}),
    ...(italic ? { italic: true } : {}),
  };
}

/**
 * Slices a paragraph into two clean layers:
 * - Layer 1 (outer): sentence/colored highlight spans (never punctured by saved vocab words)
 * - Layer 2 (inner): intact English word tokens carrying optional vocab highlight + guide annotations + inline bold/italic
 *
 * All start/end offsets strictly reference the original `paragraph` string even when `stripQuotePrefix`
 * hides a leading `"> "` visually.
 */
export function buildParagraphSegments(
  paragraph: string,
  opts: BuildParagraphSegmentsOptions
): ParagraphOuterSegment[] {
  const showMarks = opts.showMarks !== false;
  const visibleStart = opts.stripQuotePrefix && paragraph.startsWith("> ") ? 2 : 0;
  const visibleEnd = paragraph.length;
  if (visibleEnd <= visibleStart) return [];

  const resolvedWords = showMarks
    ? opts.wordHighlights
        .map((hl) => ({ hl, ...resolveHighlightSpan(paragraph, hl) }))
        .filter((r) => r.end > r.start && r.end > visibleStart)
    : [];

  const resolvedGuidePhrases = (opts.guidePhrases || []).filter(
    (p): p is GuidePhraseAnnotation & { start: number; end: number } =>
      typeof p.start === "number" &&
      typeof p.end === "number" &&
      p.end > p.start &&
      p.end > visibleStart
  );
  const resolvedDiscourse = (opts.discourseMarkers || []).filter(
    (d) => d.end > d.start && d.end > visibleStart
  );
  const resolvedAdvanced = (opts.advancedWords || []).filter(
    (a) => a.end > a.start && a.end > visibleStart
  );

  const resolvedSentences = showMarks
    ? opts.sentenceHighlights
        .map((hl) => ({ hl, ...resolveHighlightSpan(paragraph, hl) }))
        .filter((r) => r.end > r.start && r.end > visibleStart)
        .map((r) => ({
          ...r,
          start: Math.max(visibleStart, r.start),
          end: Math.min(visibleEnd, r.end),
        }))
        .filter((r) => r.end > r.start)
    : [];

  const points = new Set<number>([visibleStart, visibleEnd]);
  for (const s of resolvedSentences) {
    points.add(s.start);
    points.add(s.end);
  }
  const sorted = Array.from(points).sort((a, b) => a - b);

  // Pick one primary sentence highlight per outer slice: marked over unmarked, latest created wins.
  const rawSegments: Omit<ParagraphOuterSegment, "isEndOfNotedSentence">[] = [];
  const lastSegmentIdxByNotedSentence = new Map<string, number>();

  for (let i = 0; i < sorted.length - 1; i++) {
    const segStart = sorted[i];
    const segEnd = sorted[i + 1];
    if (segEnd <= segStart) continue;

    const covering = resolvedSentences.filter((s) => s.start <= segStart && s.end >= segEnd);
    let primary: (typeof resolvedSentences)[number] | undefined;
    if (covering.length > 0) {
      primary = covering.reduce((best, curr) => {
        const bestMarked = Boolean(opts.highlightMarks?.[best.hl.id]);
        const currMarked = Boolean(opts.highlightMarks?.[curr.hl.id]);
        if (currMarked !== bestMarked) return currMarked ? curr : best;
        return curr.hl.createdAt.localeCompare(best.hl.createdAt) >= 0 ? curr : best;
      });
    }

    const sentenceHighlight = primary?.hl;
    const mark = sentenceHighlight ? opts.highlightMarks?.[sentenceHighlight.id] : undefined;

    // Tokenize words first so inlineStyles falling mid-word never split a word token.
    const chunk = paragraph.slice(segStart, segEnd);
    const tokens: ParagraphWordToken[] = [];
    WORD_RE.lastIndex = 0;
    let cursor = 0;
    let match: RegExpExecArray | null;

    const pushNonWord = (from: number, to: number) => {
      if (to <= from) return;
      const absFrom = segStart + from;
      const absTo = segStart + to;
      // Split non-word runs at inlineStyles boundaries so CJK/punctuation bold/italic stays accurate.
      const subPoints = new Set<number>([absFrom, absTo]);
      if (opts.inlineStyles) {
        for (const st of opts.inlineStyles) {
          if (st.start > absFrom && st.start < absTo) subPoints.add(st.start);
          if (st.end > absFrom && st.end < absTo) subPoints.add(st.end);
        }
      }
      const subSorted = Array.from(subPoints).sort((a, b) => a - b);
      for (let j = 0; j < subSorted.length - 1; j++) {
        const a = subSorted[j];
        const b = subSorted[j + 1];
        if (b <= a) continue;
        const flags = getInlineFlags(a, b, opts.inlineStyles);
        const coveringWord = resolvedWords.find((w) => w.start <= a && w.end >= b)?.hl;
        const coveringPhrase = resolvedGuidePhrases.find((p) => p.start <= a && p.end >= b);
        const coveringDiscourse = resolvedDiscourse.find((d) => d.start <= a && d.end >= b);
        tokens.push({
          text: paragraph.slice(a, b),
          start: a,
          end: b,
          isWord: false,
          cleanWord: "",
          ...(coveringWord ? { wordHighlight: coveringWord } : {}),
          ...(coveringPhrase ? { guidePhrase: coveringPhrase } : {}),
          ...(coveringDiscourse ? { discourseMarker: coveringDiscourse } : {}),
          ...flags,
        });
      }
    };

    while ((match = WORD_RE.exec(chunk)) !== null) {
      if (match.index > cursor) {
        pushNonWord(cursor, match.index);
      }
      const rawWord = match[0];
      const absStart = segStart + match.index;
      const absEnd = absStart + rawWord.length;
      const cleaned = cleanWordToken(rawWord);
      const isWord = cleaned.length >= 2;
      const coveringWord = resolvedWords.find(
        (w) =>
          w.start < absEnd &&
          w.end > absStart &&
          Math.min(w.end, absEnd) - Math.max(w.start, absStart) >= Math.min(rawWord.length, 2)
      )?.hl;
      const coveringPhrase = resolvedGuidePhrases.find(
        (p) => p.start <= absStart && p.end >= absEnd
      );
      const coveringDiscourse = resolvedDiscourse.find(
        (d) => d.start <= absStart && d.end >= absEnd
      );
      const coveringAdvanced = resolvedAdvanced.find(
        (a) => a.start <= absStart && a.end >= absEnd
      );
      const flags = getInlineFlags(absStart, absEnd, opts.inlineStyles);

      tokens.push({
        text: rawWord,
        start: absStart,
        end: absEnd,
        isWord,
        cleanWord: cleaned,
        ...(coveringWord ? { wordHighlight: coveringWord } : {}),
        ...(coveringPhrase ? { guidePhrase: coveringPhrase } : {}),
        ...(coveringDiscourse ? { discourseMarker: coveringDiscourse } : {}),
        ...(coveringAdvanced ? { advancedWord: coveringAdvanced } : {}),
        ...flags,
      });
      cursor = match.index + rawWord.length;
    }

    if (cursor < chunk.length) {
      pushNonWord(cursor, chunk.length);
    }

    const segIdx = rawSegments.length;
    if (sentenceHighlight && sentenceHighlight.userNote?.trim()) {
      lastSegmentIdxByNotedSentence.set(sentenceHighlight.id, segIdx);
    }

    rawSegments.push({
      start: segStart,
      end: segEnd,
      ...(sentenceHighlight ? { sentenceHighlight } : {}),
      ...(mark ? { mark } : {}),
      tokens,
    });
  }

  return rawSegments.map((seg, idx) => ({
    ...seg,
    isEndOfNotedSentence: Boolean(
      showMarks &&
        seg.sentenceHighlight &&
        lastSegmentIdxByNotedSentence.get(seg.sentenceHighlight.id) === idx
    ),
  }));
}

export interface NormalizedDragSelection {
  kind: "ignore" | "word" | "range";
  startOffset: number;
  endOffset: number;
  text: string;
}

/**
 * Guards against micro-drag jitter that accidentally selects a 1-3 character fragment
 * inside a single English word (e.g., dragging "ex" inside "experiment"), snapping it
 * to the enclosing word instead of creating a broken mid-word highlight.
 */
export function normalizeMicroDragSelection(
  paragraph: string,
  rawStart: number,
  rawEnd: number
): NormalizedDragSelection {
  let start = Math.max(0, Math.min(rawStart, paragraph.length));
  let end = Math.max(start, Math.min(rawEnd, paragraph.length));

  while (start < end && /\s/.test(paragraph[start])) start++;
  while (end > start && /\s/.test(paragraph[end - 1])) end--;

  const text = paragraph.slice(start, end);
  if (!text) {
    return { kind: "ignore", startOffset: start, endOffset: end, text: "" };
  }

  const hasWhitespace = /\s/.test(text);
  const leftIsLetter = start > 0 && ASCII_LETTER_RE.test(paragraph[start - 1]);
  const rightIsLetter = end < paragraph.length && ASCII_LETTER_RE.test(paragraph[end]);

  // Expand accidental sub-word drag (<= 3 ASCII letters touching another letter of the same word)
  if (
    !hasWhitespace &&
    text.length <= 3 &&
    /^[A-Za-z'-]+$/.test(text) &&
    (leftIsLetter || rightIsLetter)
  ) {
    let wStart = start;
    let wEnd = end;
    while (wStart > 0 && WORD_CHAR_RE.test(paragraph[wStart - 1])) wStart--;
    while (wEnd < paragraph.length && WORD_CHAR_RE.test(paragraph[wEnd])) wEnd++;
    const fullWord = paragraph.slice(wStart, wEnd).replace(/^['-]+|['-]+$/g, "");
    if (fullWord.length >= 2) {
      const trimLeft = paragraph.slice(wStart, wEnd).search(/[^'-]/);
      const adjStart = wStart + (trimLeft >= 0 ? trimLeft : 0);
      const adjEnd = adjStart + fullWord.length;
      return {
        kind: "word",
        startOffset: adjStart,
        endOffset: adjEnd,
        text: paragraph.slice(adjStart, adjEnd),
      };
    }
  }

  // Single non-CJK character that isn't part of a word -> ignore accidental click/jitter
  if (text.length < 2 && !/[\u4e00-\u9fff]/.test(text)) {
    return { kind: "ignore", startOffset: start, endOffset: end, text };
  }

  // Pure standalone single English word
  if (!hasWhitespace && /^[A-Za-z][A-Za-z'-]*$/.test(text) && !leftIsLetter && !rightIsLetter) {
    return { kind: "word", startOffset: start, endOffset: end, text };
  }

  return { kind: "range", startOffset: start, endOffset: end, text };
}
