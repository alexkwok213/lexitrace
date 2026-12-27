import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";
import {
  CODE_BLOCK_PREFIX,
  formatImageParagraph,
  formatTablePlaceholder,
  IMAGE_BLOCK_PREFIX,
  sanitizeImageCaption,
} from "./media-blocks";
import {
  extractPublishedDateFromParagraphs,
  extractPublishedDateFromUrl,
  normalizePublishedAt,
} from "./publish-date";
import { findTrailingBoilerplateCutIndex, pruneMetaIndicesFrom } from "./web-tail-cleanup";
import type { DocumentMeta, InlineStyleSpan } from "./types";

export interface WebArticle {
  title: string;
  author?: string;
  publishedAt?: string;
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

function trimTrailingBoilerplate(paragraphs: string[], meta: DocumentMeta): void {
  const cutAt = findTrailingBoilerplateCutIndex(paragraphs);
  if (cutAt >= paragraphs.length) return;
  paragraphs.length = cutAt;
  const pruned = pruneMetaIndicesFrom(meta, cutAt);
  if (pruned.cards) meta.cards = pruned.cards;
  else delete meta.cards;
  if (pruned.inlineStyles) meta.inlineStyles = pruned.inlineStyles;
  else delete meta.inlineStyles;
  if (pruned.tables) meta.tables = pruned.tables;
  else delete meta.tables;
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

function* rawElements(root: Tree.ParentNode, depth = 0): Generator<Element> {
  if (depth > 180) return;
  for (const n of root.childNodes) {
    if (!("tagName" in n)) continue;
    yield n;
    yield* rawElements(n, depth + 1);
  }
}

function findDateInJsonLd(value: unknown, depth = 0): string | undefined {
  if (!value || typeof value !== "object" || depth > 6) return undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findDateInJsonLd(item, depth + 1);
      if (hit) return hit;
    }
    return undefined;
  }
  const obj = value as Record<string, unknown>;
  for (const key of ["datePublished", "dateCreated", "uploadDate"]) {
    const hit = normalizePublishedAt(obj[key]);
    if (hit) return hit;
  }
  if (obj["@graph"]) {
    const hit = findDateInJsonLd(obj["@graph"], depth + 1);
    if (hit) return hit;
  }
  if (obj.mainEntity) {
    const hit = findDateInJsonLd(obj.mainEntity, depth + 1);
    if (hit) return hit;
  }
  return undefined;
}

function extractPublishedDateFromHtml(
  tree: Tree.Document,
  nodes: Element[],
  root: Element,
  paragraphs: string[],
  sourceUrl?: string
): string | undefined {
  // 1. JSON-LD <script type="application/ld+json">
  for (const el of rawElements(tree)) {
    if (el.tagName !== "script") continue;
    const type = (attr(el, "type") || "").toLowerCase();
    if (!type.includes("ld+json")) continue;
    const rawJson = el.childNodes.map((c) => ("value" in c ? c.value : "")).join("").trim();
    if (!rawJson || rawJson.length > 200_000) continue;
    try {
      const parsed = JSON.parse(rawJson);
      const hit = findDateInJsonLd(parsed);
      if (hit) return hit;
    } catch {
      /* ignore malformed JSON-LD */
    }
  }

  // 2. Standard <meta> publication date tags
  const metaDateKeys = new Set([
    "article:published_time",
    "og:published_time",
    "publishdate",
    "pubdate",
    "publish_date",
    "publication_date",
    "datepublished",
    "dc.date.issued",
    "dc.date.created",
    "dc.date",
    "dcterms.issued",
    "dcterms.created",
    "citation_publication_date",
    "citation_online_date",
    "citation_date",
    "parsely-pub-date",
    "sailthru.date",
    "date",
  ]);
  for (const n of nodes) {
    if (n.tagName !== "meta") continue;
    const key = (attr(n, "property") || attr(n, "name") || attr(n, "itemprop") || "").toLowerCase();
    if (!key || !metaDateKeys.has(key)) continue;
    const hit = normalizePublishedAt(attr(n, "content") || "");
    if (hit) return hit;
  }

  // 3. Semantic <time datetime="..."> inside the article root
  for (const el of elements(root)) {
    if (el.tagName !== "time") continue;
    const hit = normalizePublishedAt(attr(el, "datetime") || clean(textOf(el)));
    if (hit) return hit;
  }

  // 4. Fallback: leading date line in body paragraphs, then URL date path
  return (
    extractPublishedDateFromParagraphs(paragraphs, { mode: "web" }) ||
    extractPublishedDateFromUrl(sourceUrl)
  );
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
  const publishedAt = extractPublishedDateFromHtml(tree, nodes, root, paragraphs, options.sourceUrl);
  if (publishedAt) meta.publishedAt = publishedAt;
  return { title, author, publishedAt, sourceUrl: options.sourceUrl, paragraphs, meta };
}
