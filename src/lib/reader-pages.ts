// Preserve absolute paragraph offsets for annotations, speech and reading history.
export function pageStarts(paragraphs: string[], book: boolean): number[] {
  const starts = [0];
  let chars = 0;
  for (let i = 0; i < paragraphs.length; i++) {
    // An embedded image can contain megabytes of base64 but only occupies one figure.
    const text = paragraphs[i].startsWith("[图片]\n") ? "" : paragraphs[i];
    const count = i - starts[starts.length - 1];
    if (count && (count >= 32 || chars + text.length > 8000 || (book && text.startsWith("# ")))) {
      starts.push(i);
      chars = 0;
    }
    chars += text.length || 1200;
  }
  return starts;
}

export function pageForParagraph(starts: number[], index: number): number {
  let page = 0;
  while (page + 1 < starts.length && starts[page + 1] <= index) page++;
  return page;
}
