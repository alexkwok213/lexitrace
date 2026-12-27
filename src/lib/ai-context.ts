import { isNonTextParagraph } from "./media-blocks";
import type { DocumentItem, HighlightItem } from "./types";

/**
 * Builds a viewport-aware context window for AI Companion chat / summarize so long books
 * send the reader's current chapter/paragraphs + TOC + local highlights instead of blindly
 * serializing the whole book and having the server truncate to Chapter 1.
 */
export function buildViewportAwareDocContext(opts: {
  doc: DocumentItem;
  focusParagraphIndex?: number;
  highlights?: HighlightItem[];
  maxChars?: number;
}): string {
  const { doc, highlights = [], maxChars = 9500 } = opts;
  const paragraphs = doc.paragraphs || [];
  if (paragraphs.length === 0) {
    return doc.summary || doc.title || "";
  }

  const fullText = paragraphs.join("\n\n");
  if (fullText.length <= maxChars) {
    return fullText;
  }

  const focus = Math.max(
    0,
    Math.min(paragraphs.length - 1, Number.isFinite(opts.focusParagraphIndex) ? (opts.focusParagraphIndex as number) : 0)
  );

  const parts: string[] = [];
  let budget = maxChars;

  // 1. Include compact chapter outline for books/long docs so AI knows the global structure.
  const chapters = doc.meta?.chapters || [];
  if (chapters.length > 1) {
    const activeChapterIdx = chapters.reduce(
      (acc, ch, i) => (ch.paragraphIndex <= focus ? i : acc),
      0
    );
    const tocLines = chapters
      .slice(0, 30)
      .map((ch, i) => `${i === activeChapterIdx ? "▶ " : ""}[第${ch.paragraphIndex + 1}段] ${ch.title}`);
    const tocBlock = `【文档章节骨架（当前位于第 ${focus + 1}/${paragraphs.length} 段）】\n${tocLines.join("\n")}`;
    if (tocBlock.length < budget * 0.25) {
      parts.push(tocBlock);
      budget -= tocBlock.length + 2;
    }
  } else {
    const posHeader = `【当前阅读位置：第 ${focus + 1} / ${paragraphs.length} 段】`;
    parts.push(posHeader);
    budget -= posHeader.length + 2;
  }

  // 2. Include up to 8 user highlights/notes near the current reading window.
  const nearbyHighlights = highlights
    .filter(
      (h) =>
        h.documentId === doc.id &&
        Math.abs(h.paragraphIndex - focus) <= 25 &&
        (h.type === "sentence" || Boolean(h.userNote))
    )
    .slice(0, 8);
  let hlBlock = "";
  if (nearbyHighlights.length > 0) {
    const lines = nearbyHighlights.map((h) => {
      const note = h.userNote ? `（批注：${h.userNote}）` : "";
      return `- [第${h.paragraphIndex + 1}段] ${h.selectedText.slice(0, 180)}${note}`;
    });
    const candidate = `【读者在附近留下的划线与批注】\n${lines.join("\n")}`;
    if (candidate.length < budget * 0.2) {
      hlBlock = candidate;
      budget -= hlBlock.length + 2;
    }
  }

  // 3. Expand symmetrically around focusParagraphIndex until budget is filled.
  let start = focus;
  let end = focus;
  const formatPara = (idx: number) => `[${idx + 1}] ${paragraphs[idx]}`;
  let windowChars = isNonTextParagraph(paragraphs[focus]) ? 0 : formatPara(focus).length;

  while (start > 0 || end < paragraphs.length - 1) {
    let grew = false;
    if (end < paragraphs.length - 1) {
      const nextIdx = end + 1;
      const len = isNonTextParagraph(paragraphs[nextIdx]) ? 0 : formatPara(nextIdx).length + 2;
      if (windowChars + len <= budget) {
        end = nextIdx;
        windowChars += len;
        grew = true;
      }
    }
    if (start > 0) {
      const prevIdx = start - 1;
      const len = isNonTextParagraph(paragraphs[prevIdx]) ? 0 : formatPara(prevIdx).length + 2;
      if (windowChars + len <= budget) {
        start = prevIdx;
        windowChars += len;
        grew = true;
      }
    }
    if (!grew) break;
  }

  const windowLines: string[] = [];
  for (let i = start; i <= end; i++) {
    const p = paragraphs[i];
    if (!p || isNonTextParagraph(p)) continue;
    windowLines.push(formatPara(i));
  }

  parts.push(`【当前视口附近正文（第 ${start + 1}–${end + 1} 段）】\n${windowLines.join("\n\n")}`);
  if (hlBlock) parts.push(hlBlock);

  return parts.join("\n\n").slice(0, maxChars);
}

/**
 * Selects up to `limit` untranslated text paragraphs starting at `startIndex` (falling back
 * to earlier untranslated paragraphs if the tail is already translated) so long articles and
 * multi-page books can generate bilingual translations incrementally page by page.
 */
export function selectParagraphsForGuide(opts: {
  paragraphs: string[];
  existingTranslations?: Record<string, string>;
  startIndex?: number;
  limit?: number;
}): { index: number; text: string }[] {
  const { paragraphs, existingTranslations = {}, startIndex = 0, limit = 24 } = opts;
  const safeStart = Math.max(0, Math.min(paragraphs.length, startIndex));
  const picked: { index: number; text: string }[] = [];

  for (let i = safeStart; i < paragraphs.length && picked.length < limit; i++) {
    const p = paragraphs[i];
    if (!p || isNonTextParagraph(p)) continue;
    if (existingTranslations[String(i)]) continue;
    picked.push({ index: i, text: p });
  }

  if (picked.length === 0 && safeStart > 0) {
    for (let i = 0; i < safeStart && picked.length < limit; i++) {
      const p = paragraphs[i];
      if (!p || isNonTextParagraph(p)) continue;
      if (existingTranslations[String(i)]) continue;
      picked.push({ index: i, text: p });
    }
  }

  return picked;
}
