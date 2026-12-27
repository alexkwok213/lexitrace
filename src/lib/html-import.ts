import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";
import {
  CODE_BLOCK_PREFIX,
  formatImageParagraph,
  formatTablePlaceholder,
  IMAGE_BLOCK_PREFIX,
  sanitizeImageCaption,
} from "./media-blocks";
import type { DocumentMeta, InlineStyleSpan } from "./types";

export interface WebArticle {
  title: string;
  author?: string;
  sourceUrl?: string;
  paragraphs: string[];
  meta: DocumentMeta;
}

export function decodePage(bytes: Uint8Array, contentType = "") {
  const head = new TextDecoder().decode(bytes.subarray(0, 4096));
  const charset = /charset\s*=\s*["']?([\w.-]+)/i;
  const encoding = contentType.match(charset)?.[1] ||
    head.match(/<meta\b[^>]*?charset\s*=\s*["']?([\w.-]+)/i)?.[1] || "utf-8";
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? "utf-8" : encoding).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

type Element = Tree.Element;
const attr = (el: Element, name: string) => el.attrs.find(a => a.name === name)?.value;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const ignore = new Set("script style template noscript svg math iframe object embed canvas audio video button select input textarea dialog nav footer aside".split(" "));
const block = new Set("article main section div header address details summary dl dt dd figure figcaption p blockquote ul ol li hr br h1 h2 h3 h4 h5 h6".split(" "));
const rootContainerTags = new Set(["html", "head", "body", "main", "article"]);

const NOISE_ATTR_RE =
  /(?:^|[\s_-])(?:related[-_ ]?(?:articles?|posts?|stories|content|reading|links?)|recommended[-_ ]?(?:articles?|posts?|stories|reading)|more[-_ ]?(?:stories|articles?|posts?)|read[-_ ]?next|you[-_ ]?(?:may|might)[-_ ]?also[-_ ]?like|comment[-_ ]?(?:section|list|form|box|thread|area)|comments[-_ ]?(?:section|wrapper|container)|disqus|utterances|giscus|share[-_ ]?(?:buttons?|bar|links?|tools?|widget)|social[-_ ]?(?:share|links?|bar|buttons?)|follow[-_ ]?us|newsletter|subscribe[-_ ]?(?:box|form|banner|widget)|signup[-_ ]?(?:box|banner)|cookie[-_ ]?(?:banner|consent|notice)|breadcrumbs?|post[-_ ]?tags|article[-_ ]?tags|posted[-_ ]?in|site[-_ ]?footer|page[-_ ]?footer|article[-_ ]?footer|post[-_ ]?footer)(?:$|[\s_-])/i;

const NOISE_ARIA_RE =
  /^(?:related\s+(?:articles?|posts?|stories|reading|content)|recommended|more\s+(?:stories|articles?)|read\s+next|comments?|share(?:\s+this)?|follow\s+us|newsletter|subscribe|breadcrumbs?|advertisement|相关文章|相关阅读|推荐阅读|评论区?|分享|关注我们)/i;

function isNoiseContainer(el: Element): boolean {
  if (rootContainerTags.has(el.tagName)) return false;
  const aria = clean(attr(el, "aria-label") || "");
  if (aria && NOISE_ARIA_RE.test(aria)) return true;
  const sig = [
    attr(el, "id"),
    attr(el, "class"),
    attr(el, "data-testid"),
    attr(el, "data-module"),
    attr(el, "data-component"),
  ]
    .filter(Boolean)
    .join(" ");
  return Boolean(sig && NOISE_ATTR_RE.test(sig));
}

function skip(el: Element) {
  return ignore.has(el.tagName) || attr(el, "hidden") !== undefined || attr(el, "aria-hidden") === "true" ||
    /^(navigation|banner|contentinfo|complementary|dialog)$/i.test(attr(el, "role") || "") ||
    /(?:^|;)\s*(display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attr(el, "style") || "") ||
    isNoiseContainer(el);
}

const TRAILING_BOILERPLATE_HEADING_RE =
  /^(?:related\s+(?:articles?|posts?|stories|reading|content|links?|topics?)|recommended(?:\s+(?:for\s+you|articles?|posts?|reading|stories))?|you\s+(?:may|might)\s+also\s+like|more\s+(?:stories|articles?|posts?|to\s+read)|read\s+next|up\s+next|next\s+read|keep\s+reading|continue\s+reading|popular\s+(?:posts?|articles?|stories)|trending\s+(?:now|stories|articles?)|latest\s+(?:posts?|articles?|stories)|leave\s+a\s+(?:comment|reply)|comments?(?:\s*\(\d+\))?|join\s+the\s+(?:discussion|conversation)|share\s+this(?:\s+(?:article|post|story))?|follow\s+us(?:\s+on)?|subscribe(?:\s+to\s+(?:our\s+)?newsletter)?|sign\s+up\s+for\s+(?:our\s+)?newsletter|相关(?:文章|阅读|推荐|内容|报道)|推荐阅读|延伸阅读|精彩推荐|往期推荐|猜你喜欢|更多(?:文章|阅读|推荐)|热门评论|全部评论|精选评论|评论区|发表评论|写评论|分享到|关注我们|订阅我们|版权声明)[:：]?$/i;

const TRAILING_MORE_FROM_RE = /^more\s+from\s+.{2,45}$/i;

const TRAILING_TAXONOMY_LABEL_RE =
  /^(?:posted\s+in|filed\s+under|tagged(?:\s+with)?|tags?|topics?|categories|category|分类|标签|文章标签|本文标签)[:：]?$/i;

function stripHeadingMark(para: string): string {
  return para.replace(/^#{1,2}\s+/, "").trim();
}

function looksLikeCardStream(tail: string[]): boolean {
  if (tail.length === 0) return false;
  let cardSignals = 0;
  for (const item of tail.slice(0, 12)) {
    if (
      item.startsWith(IMAGE_BLOCK_PREFIX) ||
      /^#{1,2}\s+/.test(item) ||
      /\b\d+[- ]?min(?:ute)?\s+read\b/i.test(item) ||
      /^by\s+[A-Z]/i.test(item)
    ) {
      cardSignals++;
    }
  }
  return cardSignals >= 2;
}

function effectiveTextLength(text: string): number {
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  return text.length + cjk * 1.5;
}

function trimTrailingBoilerplate(paragraphs: string[], meta: DocumentMeta): void {
  if (paragraphs.length < 4) return;
  let effectiveCharsBefore = 0;
  let bodyCountBefore = 0;
  let cutAt = paragraphs.length;
  const minIndex = Math.max(3, Math.floor(paragraphs.length * 0.35));

  for (let i = 0; i < paragraphs.length; i++) {
    const raw = paragraphs[i];
    const isHeading = /^#{1,2}\s+/.test(raw);
    const label = stripHeadingMark(raw);

    if (i >= minIndex && bodyCountBefore >= 2 && effectiveCharsBefore >= 180 && label.length <= 60) {
      if (TRAILING_BOILERPLATE_HEADING_RE.test(label)) {
        cutAt = i;
        break;
      }
      if (isHeading && TRAILING_MORE_FROM_RE.test(label) && looksLikeCardStream(paragraphs.slice(i + 1))) {
        cutAt = i;
        break;
      }
    }

    if (!raw.startsWith(IMAGE_BLOCK_PREFIX) && !raw.startsWith(CODE_BLOCK_PREFIX)) {
      const effLen = effectiveTextLength(label);
      effectiveCharsBefore += effLen;
      if (!isHeading && effLen >= 25) bodyCountBefore++;
    }
  }

  // Also strip a short trailing "Posted in / Tags" taxonomy list immediately preceding the end/cutoff.
  const searchStart = Math.max(3, cutAt - 10);
  for (let i = searchStart; i < cutAt; i++) {
    const label = stripHeadingMark(paragraphs[i]);
    if (!TRAILING_TAXONOMY_LABEL_RE.test(label)) continue;
    const after = paragraphs.slice(i + 1, cutAt);
    const looksLikeShortTags =
      after.length >= 1 &&
      after.length <= 8 &&
      after.every((item) => {
        const t = item.replace(/^(?:•|\d+\.)\s+/, "").trim();
        return t.length > 0 && t.length <= 50 && !/[.!?。！？]/.test(t);
      });
    if (looksLikeShortTags || after.length === 0) {
      cutAt = i;
      break;
    }
  }

  if (cutAt >= paragraphs.length) return;
  paragraphs.length = cutAt;
  if (meta.cards) {
    for (const k of Object.keys(meta.cards)) {
      if (Number(k) >= cutAt) delete meta.cards[Number(k)];
    }
    if (Object.keys(meta.cards).length === 0) delete meta.cards;
  }
  if (meta.inlineStyles) {
    for (const k of Object.keys(meta.inlineStyles)) {
      if (Number(k) >= cutAt) delete meta.inlineStyles[Number(k)];
    }
    if (Object.keys(meta.inlineStyles).length === 0) delete meta.inlineStyles;
  }
  if (meta.tables) {
    for (const k of Object.keys(meta.tables)) {
      if (Number(k) >= cutAt) delete meta.tables[Number(k)];
    }
    if (Object.keys(meta.tables).length === 0) delete meta.tables;
  }
}

function* elements(root: Tree.ParentNode, depth = 0): Generator<Element> {
  if (depth > 180) throw new Error("HTML 嵌套过深，请复制正文导入。");
  for (const n of root.childNodes) {
    if (!("tagName" in n) || skip(n)) continue;
    yield n;
    yield* elements(n, depth + 1);
  }
}

function textOf(node: Tree.Node): string {
  if ("value" in node) return node.value;
  if ("tagName" in node && skip(node)) return "";
  if (node.nodeName === "br") return "\n";
  return "childNodes" in node ? node.childNodes.map(textOf).join("") : "";
}

function getImage(el: Element, sourceUrl?: string) {
  const src = (attr(el, "data-src") || attr(el, "src") || "").trim();
  if (!src || ["width", "height"].some(k => /^[01]$/.test(attr(el, k) || ""))) return;
  if (/^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(src)) return src.replace(/\s/g, "");
  // A local file must never trigger requests to paths or hosts embedded in it.
  if (!sourceUrl || src.length > 4096) return;
  try {
    const url = new URL(src, sourceUrl);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* Malformed image references are optional. */ }
}

// Parse to inert nodes in both runtimes. No original markup enters the live DOM.
export function parseHtmlArticle(html: string, options: { sourceUrl?: string; fileName?: string } = {}): WebArticle {
  const tree = parse(html);
  const nodes = [...elements(tree)];
  const first = (tag: string) => nodes.find(el => el.tagName === tag);
  const metadata = (name: string) => {
    const el = nodes.find(n => n.tagName === "meta" && (attr(n, "name") || attr(n, "property"))?.toLowerCase() === name);
    return el ? clean(attr(el, "content") || "") : "";
  };
  const body = first("body");
  if (!body) throw new Error("没有找到可读正文，请检查 HTML 文件或粘贴正文。");
  const main = first("main") || nodes.find(el => attr(el, "role") === "main");
  const articles = nodes.filter(n => n.tagName === "article");
  const singleArticle = articles.length === 1 ? articles[0] : undefined;
  // A page may place an unrelated recommendation outside the main text.
  const articleInMain = singleArticle && (!main || [...elements(main)].includes(singleArticle));
  const root = articleInMain ? singleArticle : main || body;
  const heading = [...elements(root)].find(el => el.tagName === "h1");
  const titleEl = first("title");
  const host = options.sourceUrl ? new URL(options.sourceUrl).hostname.replace(/^www\./, "") : "";
  const title = metadata("og:title") || (heading && clean(textOf(heading))) || (titleEl && clean(textOf(titleEl))) ||
    options.fileName?.replace(/\.html?$/i, "") || host || "未命名网页";
  const author = metadata("author") || metadata("article:author") || host;
  const paragraphs: string[] = [];
  const meta: DocumentMeta = options.fileName ? { htmlFileName: options.fileName } : {};
  let text = "";
  let spans: InlineStyleSpan[] = [];
  let prefix = "";
  let card = false;
  let lastImageUrl = "";
  const pushParagraph = (value: string) => {
    if (paragraphs.length >= 20000) throw new Error("网页段落过多，请分篇导入。");
    if (!value.startsWith(IMAGE_BLOCK_PREFIX)) lastImageUrl = "";
    return paragraphs.push(value) - 1;
  };
  const flush = () => {
    const content = text.trimEnd();
    if (content && !(paragraphs.length === 0 && prefix === "# " && content === title)) {
      const idx = pushParagraph(prefix + content);
      if (card) (meta.cards ??= {})[idx] = true;
      if (spans.length) (meta.inlineStyles ??= {})[idx] = spans.map(s => ({
        ...s, start: s.start + prefix.length, end: Math.min(content.length, s.end) + prefix.length,
      }));
    }
    if (content) prefix = "";
    text = "";
    spans = [];
  };
  const add = (raw: string, bold: boolean, italic: boolean) => {
    let str = raw.replace(/\s+/g, " ");
    if (!text || text.endsWith(" ")) str = str.trimStart();
    if (str.trim() && (bold || italic)) {
      spans.push({ start: text.length, end: text.length + str.length, bold, italic });
    }
    text += str;
  };
  function walk(node: Tree.Node, bold = false, italic = false) {
    if ("value" in node) return add(node.value, bold, italic);
    if (!("tagName" in node) || skip(node)) return;
    const tag = node.tagName;
    if (tag === "img") {
      const url = getImage(node, options.sourceUrl);
      const rawAlt = clean(attr(node, "alt") || "");
      const alt = sanitizeImageCaption(rawAlt, url || "");
      if (url) {
        flush();
        if (url !== lastImageUrl) {
          pushParagraph(formatImageParagraph(url, alt));
          lastImageUrl = url;
        }
      } else if (alt) add(alt, bold, italic);
      return;
    }
    if (tag === "pre") {
      flush();
      const code = textOf(node).trimEnd();
      if (code) pushParagraph(CODE_BLOCK_PREFIX + code);
      return;
    }
    if (tag === "table") {
      flush();
      const rows = [...elements(node)].filter(n => n.tagName === "tr").map(tr =>
        tr.childNodes.filter((c): c is Element => "tagName" in c && (c.tagName === "th" || c.tagName === "td") && !skip(c))
          .map(cell => clean(textOf(cell)))
      ).filter(row => row.length);
      if (!rows.length) return;
      const [headers, ...rest] = rows;
      // Wider or longer tables would be truncated by the synced metadata schema.
      if (headers.length > 12 || rest.length > 200 || headers.some(c => c.length > 300) ||
          rest.some(row => row.length > headers.length || row.some(c => c.length > 600))) {
        for (const row of rows) pushParagraph(row.join(" | "));
      } else {
        const table = { headers, rows: rest };
        (meta.tables ??= {})[paragraphs.length] = table;
        pushParagraph(formatTablePlaceholder(table));
      }
      return;
    }
    if (block.has(tag)) flush();
    if (tag === "br" || tag === "hr") return;
    if (/^h[1-6]$/.test(tag)) prefix = tag === "h1" ? "# " : "## ";
    const previousCard = card;
    if (tag === "blockquote") card = true;
    let number = Number(attr(node, "start")) || 1;
    for (const child of node.childNodes) {
      if (child.nodeName === "li") {
        flush();
        prefix = tag === "ol" ? number++ + ". " : "• ";
      }
      walk(child, bold || tag === "strong" || tag === "b", italic || tag === "em" || tag === "i");
    }
    if (block.has(tag)) flush();
    if (tag === "li" || /^h[1-6]$/.test(tag)) prefix = "";
    card = previousCard;
  }
  walk(root);
  flush();
  trimTrailingBoilerplate(paragraphs, meta);
  if (!paragraphs.length) throw new Error("没有找到可读正文。动态或需登录的页面可用剪藏插件或粘贴正文。");
  return { title, author, sourceUrl: options.sourceUrl, paragraphs, meta };
}
