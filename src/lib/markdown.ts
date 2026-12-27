import { formatImageParagraph } from "./media-blocks";

export interface ParsedMarkdownDoc {
  title: string;
  author?: string;
  sourceUrl?: string;
  summary?: string;
  tags: string[];
  paragraphs: string[];
  kind: "article" | "ai_note";
}

export interface ParseMarkdownOptions {
  /**
   * Resolve a raw image reference (relative path, Obsidian wiki filename, or URL)
   * into a renderable URL. Return null/undefined to omit the image.
   */
  resolveImageUrl?: (rawSrc: string) => string | null | undefined;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|svg)(?:[?#].*)?$/i;

const IMAGE_TOKEN_RE =
  /!\[([^\]]*)\]\((<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\)|!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;

function defaultResolveImageUrl(rawSrc: string): string | null {
  const trimmed = rawSrc.trim().replace(/^<|>$/g, "");
  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith("/api/assets/") ||
    trimmed.startsWith("data:image/")
  ) {
    return trimmed;
  }
  return null;
}

function extractAltFromImgTag(imgTag: string): string {
  const match = imgTag.match(/\balt=["']([^"']*)["']/i);
  return match ? match[1].trim() : "";
}

export function extractImageRefsFromMarkdown(raw: string): string[] {
  const refs: string[] = [];
  const seen = new Set<string>();
  const re = new RegExp(IMAGE_TOKEN_RE.source, "gi");
  let match: RegExpExecArray | null;

  while ((match = re.exec(raw)) !== null) {
    let src = "";
    if (match[2]) {
      src = match[2].trim().replace(/^<|>$/g, "");
    } else if (match[3]) {
      const target = match[3].trim();
      if (IMAGE_EXT_RE.test(target)) {
        src = target;
      }
    } else if (match[5]) {
      src = match[5].trim();
    }

    if (src && !seen.has(src)) {
      seen.add(src);
      refs.push(src);
    }
  }
  return refs;
}

function cleanInlineMarkdown(text: string): string {
  return text
    // Strip any unresolved markdown/wiki/html image tags
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/!\[\[[^\]]+\]\]/g, "")
    .replace(/<img\b[^>]*>/gi, "")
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

function splitTextAndImages(
  rawText: string,
  resolveUrl: (rawSrc: string) => string | null | undefined,
  minTextLength = 6
): string[] {
  const re = new RegExp(IMAGE_TOKEN_RE.source, "gi");
  const out: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(rawText)) !== null) {
    const isWiki = Boolean(match[3]);
    const rawSrc = (match[2] || match[3] || match[5] || "").trim().replace(/^<|>$/g, "");
    if (isWiki && !IMAGE_EXT_RE.test(rawSrc)) {
      continue;
    }

    const before = rawText.slice(lastIndex, match.index);
    const cleanedBefore = cleanInlineMarkdown(before);
    if (cleanedBefore.length >= minTextLength) {
      out.push(cleanedBefore);
    }

    const alt = match[2]
      ? (match[1] || "").trim()
      : match[3]
      ? (match[4] || "").trim()
      : extractAltFromImgTag(match[0]);

    const resolved = resolveUrl(rawSrc);
    if (resolved) {
      out.push(formatImageParagraph(resolved, alt));
    }

    lastIndex = re.lastIndex;
  }

  const tail = rawText.slice(lastIndex);
  const cleanedTail = cleanInlineMarkdown(tail);
  if (cleanedTail.length >= minTextLength) {
    out.push(cleanedTail);
  }

  return out;
}

export function parseMarkdownDocument(
  raw: string,
  fallbackFilename: string,
  options?: ParseMarkdownOptions
): ParsedMarkdownDoc {
  const resolveUrl = options?.resolveImageUrl ?? defaultResolveImageUrl;

  let content = raw.replace(/\r\n/g, "\n");
  let title = fallbackFilename.replace(/\.(md|markdown|txt)$/i, "").trim();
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

  // Split body into clean blocks (headings, quotes, paragraphs, list items, images)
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
      const stripped = trimmed
        .split("\n")
        .map((l) => l.replace(/^>\s?/, "").replace(/^\[![^\]]+\]\s*/, ""))
        .join(" ");
      const parts = splitTextAndImages(stripped, resolveUrl, 1);
      for (const part of parts) {
        if (part.startsWith("[图片]\n")) {
          paragraphs.push(part);
        } else {
          paragraphs.push(`> ${part}`);
        }
      }
      continue;
    }

    // Bullet list block -> split into readable lines
    const lines = trimmed.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length > 1 && lines.every((l) => /^[-*+]\s+/.test(l))) {
      for (const li of lines) {
        const body = li.replace(/^[-*+]\s+/, "");
        const parts = splitTextAndImages(body, resolveUrl, 1);
        for (const part of parts) {
          if (part.startsWith("[图片]\n")) {
            paragraphs.push(part);
          } else {
            paragraphs.push(`• ${part}`);
          }
        }
      }
      continue;
    }

    // Markdown table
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

    // Normal paragraph (may contain standalone or inline images)
    const parts = splitTextAndImages(lines.join(" "), resolveUrl, 6);
    for (const part of parts) {
      paragraphs.push(part);
    }
  }

  // Detect whether this is a Chinese study note vs English article
  const cjkCount = (
    paragraphs
      .filter((p) => !p.startsWith("[图片]\n") && !p.startsWith("[代码块]\n"))
      .slice(0, 6)
      .join("")
      .match(/[\u4e00-\u9fff]/g) || []
  ).length;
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
