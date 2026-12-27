import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";
import { CODE_BLOCK_PREFIX, formatImageParagraph, formatTablePlaceholder } from "./media-blocks";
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
function skip(el: Element) {
  return ignore.has(el.tagName) || attr(el, "hidden") !== undefined || attr(el, "aria-hidden") === "true" ||
    /^(navigation|banner|contentinfo|complementary|dialog)$/i.test(attr(el, "role") || "") ||
    /(?:^|;)\s*(display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attr(el, "style") || "");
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
  const pushParagraph = (value: string) => {
    if (paragraphs.length >= 20000) throw new Error("网页段落过多，请分篇导入。");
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
      const alt = clean(attr(node, "alt") || "");
      if (url) {
        flush();
        pushParagraph(formatImageParagraph(url, alt));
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
  if (!paragraphs.length) throw new Error("没有找到可读正文。动态或需登录的页面可用剪藏插件或粘贴正文。");
  return { title, author, sourceUrl: options.sourceUrl, paragraphs, meta };
}
