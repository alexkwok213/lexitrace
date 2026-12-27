import type { DocumentItem } from "./types";

export function sourcePage(doc: DocumentItem, index: number) {
  const exact = doc.meta?.pdfPages?.[index];
  if (exact) return exact;
  const chapter = doc.meta?.chapters?.filter(c => c.pageStart && c.paragraphIndex <= index).at(-1);
  return chapter?.pageStart ?? 1;
}

// PDF.js may split a single word across font runs. Compare without layout spaces,
// but always return offsets in the stored paragraph, shared by marks and lookups.
function compact(text: string) {
  const offsets: number[] = [];
  let value = "";
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i])) continue;
    const ch = text[i].normalize("NFKC");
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
  let cursor = 0;
  for (let index = Math.max(0, first - 1); index < end; index++) {
    const para = doc.paragraphs[index];
    if (pages && (pages[index] > page || (pages[index + 1] ?? Infinity) < page)) continue;
    if (!para || para.startsWith("[图片]") || para.startsWith("[表格]")) continue;
    const prefix = para.match(/^#{1,3} /)?.[0].length ?? 0;
    const text = compact(para.slice(prefix));
    if (!text.value) continue;
    let from = 0;
    let at = pages && pages[index] < page ? -1 : layer.value.indexOf(text.value, cursor);
    if (at < 0) {
      // A paragraph can start on the previous PDF page or continue onto the next.
      const head = layer.value.slice(cursor, cursor + 16);
      if (head.length >= 12 && text.value.indexOf(head) > 0) {
        from = text.value.indexOf(head);
        at = cursor;
      } else if (text.value.length >= 16 && (!pages || pages[index] === page)) {
        at = layer.value.indexOf(text.value.slice(0, 16), cursor);
      }
    }
    if (at < 0) continue;
    let n = 0;
    while (from + n < text.value.length && text.value[from + n] === layer.value[at + n]) n++;
    if (n < Math.min(12, text.value.length)) continue;
    for (let j = 0; j < n; j++) {
      points[layer.offsets[at + j]] = { index, offset: prefix + text.offsets[from + j] };
    }
    cursor = at + n;
    if (cursor >= layer.value.length) break;
  }
  return points;
}
