import type { HighlightItem } from "./types";

/**
 * Computes exact character offsets inside a paragraph element from a DOM Range.
 * Unlike String.indexOf(), this stays correct when the selected phrase appears
 * more than once in the paragraph.
 */
export function getSelectionOffsetsInParagraph(
  paragraphElement: HTMLElement,
  range: Range
): { startOffset: number; endOffset: number; selectedText: string } | null {
  if (!paragraphElement.contains(range.commonAncestorContainer)) return null;
  const selectedText = range.toString();
  if (!selectedText.trim()) return null;

  const preRange = range.cloneRange();
  preRange.selectNodeContents(paragraphElement);
  preRange.setEnd(range.startContainer, range.startOffset);

  const startOffset = preRange.toString().length;
  return { startOffset, endOffset: startOffset + selectedText.length, selectedText };
}

/**
 * Resolves a stored highlight's span against current paragraph text.
 * Falls back to the closest text occurrence when legacy offsets were wrong.
 */
export function resolveHighlightSpan(
  paragraph: string,
  highlight: Pick<HighlightItem, "startOffset" | "endOffset" | "selectedText">
): { start: number; end: number } {
  const target = (highlight.selectedText || "").trim();
  if (!target) return { start: 0, end: 0 };

  const start = Math.max(0, highlight.startOffset || 0);
  const end = Math.min(paragraph.length, highlight.endOffset || 0);
  if (
    end > start &&
    paragraph.slice(start, end).trim().toLowerCase() === target.toLowerCase() &&
    end - start >= target.length - 2 &&
    end - start <= target.length + 2
  ) {
    return { start, end };
  }

  const lowerPara = paragraph.toLowerCase();
  const needle = target.toLowerCase();
  const isWordChar = (ch: string | undefined) => Boolean(ch && /[A-Za-z0-9]/.test(ch));
  const requireStartBoundary = isWordChar(needle[0]);
  const requireEndBoundary = isWordChar(needle[needle.length - 1]);
  const positions: number[] = [];
  let idx = lowerPara.indexOf(needle, 0);
  while (idx !== -1) {
    const startOk = !requireStartBoundary || !isWordChar(lowerPara[idx - 1]);
    const endOk = !requireEndBoundary || !isWordChar(lowerPara[idx + needle.length]);
    if (startOk && endOk) {
      positions.push(idx);
    }
    idx = lowerPara.indexOf(needle, idx + 1);
  }

  if (positions.length === 0) return { start: 0, end: 0 };
  const best = positions.reduce((prev, curr) =>
    Math.abs(curr - start) < Math.abs(prev - start) ? curr : prev
  );
  return { start: best, end: Math.min(paragraph.length, best + target.length) };
}

export function findDuplicateHighlight(
  highlights: HighlightItem[],
  candidate: Pick<
    HighlightItem,
    "documentId" | "type" | "paragraphIndex" | "startOffset" | "endOffset" | "selectedText"
  >
): HighlightItem | undefined {
  return highlights.find((h) => {
    if (
      h.documentId !== candidate.documentId ||
      h.type !== candidate.type ||
      h.paragraphIndex !== candidate.paragraphIndex
    ) {
      return false;
    }
    if (h.endOffset > h.startOffset && candidate.endOffset > candidate.startOffset) {
      if (h.startOffset === candidate.startOffset && h.endOffset === candidate.endOffset) {
        return true;
      }
    }
    const sameText =
      h.selectedText.trim().toLowerCase() === candidate.selectedText.trim().toLowerCase();
    if (!sameText) return false;
    // Legacy fallback when offsets were 0 or overlapped heavily
    const overlapStart = Math.max(h.startOffset, candidate.startOffset);
    const overlapEnd = Math.min(h.endOffset, candidate.endOffset);
    return overlapEnd > overlapStart || (h.startOffset === 0 && candidate.startOffset === 0);
  });
}
