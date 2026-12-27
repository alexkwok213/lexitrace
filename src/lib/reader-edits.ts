import type { DocumentItem, KnowledgeState, Revision, TextChange } from "./types";
import { isNonTextParagraph } from "./media-blocks";

export function cleanRevisions(input: unknown): Revision[] | undefined {
  if (!Array.isArray(input)) return;
  const history: Revision[] = [];
  let size = 0;
  for (const entry of input.slice(0, 50)) {
    if (!entry || typeof entry.at !== "string" || !Number.isFinite(Date.parse(entry.at)) ||
        !Array.isArray(entry.changes) || !entry.changes.length || entry.changes.length > 100) break;
    const changes: TextChange[] = [];
    for (const change of entry.changes) {
      if (!change || !Number.isSafeInteger(change.index) || change.index < 0 ||
          !Number.isSafeInteger(change.start) || change.start < 0 ||
          typeof change.before !== "string" || !change.before.trim() ||
          typeof change.after !== "string" || !change.after.trim()) break;
      const { index, start, before, after } = change;
      size += before.length + after.length;
      if (size > 200000) break;
      changes.push({ index, start, before, after });
    }
    if (changes.length !== entry.changes.length) break;
    history.push({ at: entry.at, changes, restored: entry.restored === true });
  }
  return history.length ? history : undefined;
}

// Undo the selected change and all newer ones, preserving a way back after restoration.
export function undoThrough(history: Revision[], index: number): TextChange[] {
  const result: TextChange[] = [];
  for (const row of history.slice(0, index + 1)) {
    for (const c of [...row.changes].reverse()) {
      const last = result.at(-1);
      if (last && last.index === c.index && last.start === c.start &&
          last.before === c.before && last.after === c.after) result.pop();
      else result.push({ ...c, before: c.after, after: c.before });
    }
  }
  return result;
}

export function reviseText(state: KnowledgeState, doc: DocumentItem, changes: TextChange[], restored: boolean) {
  const current = state.documents.find(d => d.id === doc.id);
  if (!current || current.paragraphs !== doc.paragraphs || !changes.length) return state;
  const paragraphs = [...doc.paragraphs];
  const meta = { ...current.meta };
  const at = new Date().toISOString();
  meta.revisions = cleanRevisions([{ at, changes, restored }, ...(meta.revisions || [])]);
  if (!meta.revisions) return state;
  let highlights = state.highlights;
  for (const { index, start, before, after } of changes) {
    const text = paragraphs[index];
    const end = start + before.length;
    if (!text || isNonTextParagraph(text) || text.slice(start, end) !== before) return state;
    const next = text.slice(0, start) + after + text.slice(end);
    if (isNonTextParagraph(next)) return state;
    paragraphs[index] = next;
    const delta = after.length - before.length;
    const range = (a: number, b: number) => ({
      start: a >= end ? a + delta : Math.min(a, start),
      end: b <= start ? b : Math.max(start + after.length, b + delta),
    });
    // A partial style or note inside a replacement cannot be moved unambiguously.
    const splits = (a: number, b: number) => (a > start && a < end) || (b > start && b < end);
    const styles = meta.inlineStyles?.[index];
    if (styles?.some(s => splits(s.start, s.end)) || highlights.some(h => h.documentId === doc.id &&
        h.paragraphIndex === index && splits(h.startOffset, h.endOffset))) return state;
    if (styles) meta.inlineStyles = { ...meta.inlineStyles,
      [index]: styles.map(s => ({ ...s, ...range(s.start, s.end) })) };
    highlights = highlights.map(h => {
      if (h.documentId !== doc.id || h.paragraphIndex !== index || h.endOffset <= start) return h;
      const span = range(h.startOffset, h.endOffset);
      return { ...h, startOffset: span.start, endOffset: span.end, selectedText: next.slice(span.start, span.end) };
    });
  }
  const updated = { ...current, paragraphs, meta, updatedAt: at };
  return { ...state, highlights, documents: state.documents.map(d => d.id === doc.id ? updated : d) };
}
