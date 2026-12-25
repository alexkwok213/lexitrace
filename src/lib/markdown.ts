export interface ParsedMarkdownDoc {
  title: string;
  author?: string;
  sourceUrl?: string;
  summary?: string;
  tags: string[];
  paragraphs: string[];
  kind: "article" | "ai_note";
}

function cleanInlineMarkdown(text: string): string {
  return text
    // Strip markdown images ![alt](url)
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    // Convert [[Target|Alias]] or [[Target]] to readable text
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    // Convert [label](url) to label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // Strip bold/italic markers so offsets & highlights stay clean
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,!?;:]|$)/g, "$1$2")
    // Unescape escaped brackets
    .replace(/\\([\[\]*_])/g, "$1")
    .replace(/\u2060/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseMarkdownDocument(raw: string, fallbackFilename: string): ParsedMarkdownDoc {
  let content = raw.replace(/\r\n/g, "\n");
  let title = fallbackFilename.replace(/\.md$/i, "").trim();
  let author: string | undefined;
  let sourceUrl: string | undefined;
  let summary: string | undefined;
  const tags: string[] = [];

  // Parse YAML frontmatter
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fmMatch) {
    const fm = fmMatch[1];
    content = content.slice(fmMatch[0].length);

    const lines = fm.split("\n");
    let currentKey = "";
    const authors: string[] = [];

    for (const line of lines) {
      const keyVal = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
      if (keyVal) {
        currentKey = keyVal[1].toLowerCase();
        const val = keyVal[2].trim().replace(/^["']|["']$/g, "");
        if (!val) continue;
        if (currentKey === "title") title = val;
        if (currentKey === "source" || currentKey === "url") {
          if (/^https?:\/\//i.test(val)) sourceUrl = val;
        }
        if (currentKey === "author") {
          authors.push(cleanInlineMarkdown(val));
        }
        if (currentKey === "description") summary = val;
      } else if (/^\s*-\s+/.test(line)) {
        const item = line
          .replace(/^\s*-\s+/, "")
          .trim()
          .replace(/^["']|["']$/g, "");
        const cleaned = cleanInlineMarkdown(item);
        if (!cleaned) continue;
        if (currentKey === "author") authors.push(cleaned);
        if (currentKey === "tags" && cleaned !== "clippings") tags.push(cleaned);
      }
    }

    if (authors.length > 0) {
      author = authors.slice(0, 3).join(", ");
    }
  }

  // Split body into clean blocks (headings, quotes, paragraphs, list items)
  const rawBlocks = content.split(/\n{2,}/);
  const paragraphs: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];

  for (const block of rawBlocks) {
    const trimmed = block.trim();
    if (!trimmed || trimmed === "---") continue;

    // Handle fenced code blocks (including mermaid)
    if (trimmed.startsWith("```")) {
      if (trimmed.endsWith("```") && trimmed.length > 6) {
        paragraphs.push(`[代码块]\n${trimmed.replace(/^```[^\n]*\n?/, "").replace(/\n?```$/, "")}`);
        continue;
      }
      inCodeBlock = !inCodeBlock;
      if (inCodeBlock) {
        codeLines = [trimmed.replace(/^```[^\n]*\n?/, "")];
      } else {
        codeLines.push(trimmed.replace(/\n?```$/, ""));
        paragraphs.push(`[代码块]\n${codeLines.join("\n")}`);
        codeLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(trimmed);
      continue;
    }

    // Skip pure markdown tables divider-only noise or pure image blocks
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) continue;

    // Heading
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1];
      const text = cleanInlineMarkdown(headingMatch[2]);
      if (text) paragraphs.push(`${level} ${text}`);
      continue;
    }

    // Callout / blockquote
    if (trimmed.startsWith(">")) {
      const cleanedQuote = trimmed
        .split("\n")
        .map((l) => l.replace(/^>\s?/, "").replace(/^\[![^\]]+\]\s*/, ""))
        .map(cleanInlineMarkdown)
        .filter(Boolean)
        .join(" ");
      if (cleanedQuote) paragraphs.push(`> ${cleanedQuote}`);
      continue;
    }

    // Bullet list block -> split into readable lines or keep clean
    const lines = trimmed.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length > 1 && lines.every((l) => /^[-*+]\s+/.test(l))) {
      for (const li of lines) {
        const cleanedLi = cleanInlineMarkdown(li.replace(/^[-*+]\s+/, ""));
        if (cleanedLi) paragraphs.push(`• ${cleanedLi}`);
      }
      continue;
    }

    // Skip markdown table noise if empty, otherwise flatten nicely
    if (lines.every((l) => l.startsWith("|"))) {
      const rows = lines
        .filter((l) => !/^\|[\s:-]+\|$/.test(l.replace(/\|/g, "|").trim()))
        .map((l) =>
          l
            .split("|")
            .map((c) => cleanInlineMarkdown(c.replace(/<br\s*\/?>/gi, " ")))
            .filter(Boolean)
            .join(" · ")
        )
        .filter(Boolean);
      if (rows.length > 0) {
        paragraphs.push(`> ${rows.join(" | ")}`);
      }
      continue;
    }

    // Normal paragraph
    const joined = cleanInlineMarkdown(lines.join(" "));
    // Filter out tiny single-line nav/author artifacts like "VP, Distinguished Engineer" only if super short? Keep >= 8 chars
    if (joined.length >= 6) {
      paragraphs.push(joined);
    }
  }

  // Detect whether this is a Chinese study note vs English article
  const cjkCount = (paragraphs.slice(0, 6).join("").match(/[\u4e00-\u9fff]/g) || []).length;
  const isNote = /精读笔记|笔记|总结/.test(title) || cjkCount > 120;

  if (tags.length === 0) {
    tags.push(isNote ? "精读笔记" : "AI 原文");
  }

  return {
    title,
    author,
    sourceUrl,
    summary,
    tags,
    paragraphs,
    kind: isNote ? "ai_note" : "article",
  };
}
