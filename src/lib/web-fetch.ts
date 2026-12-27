import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { decodePage, parseHtmlArticle, type WebArticle } from "./html-import";
import { fetchSafeBuffer, HostLookupError } from "./url-safety";

export class WebImportError extends Error {
  constructor(message: string, status: number, retryable = false) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
  status: number;
  retryable: boolean;
}

// Reuse the validated DNS answer for this connection, preserving the original Host and TLS SNI.
function publicGet(url: URL, address: string, headers: Record<string, string>, signal: AbortSignal) {
  return new Promise<Response>((resolve, reject) => {
    const get = url.protocol === "https:" ? httpsGet : httpGet;
    const req = get(url, {
      signal, agent: false, family: isIP(address),
      headers: { ...headers, "Accept-Encoding": "identity" },
      lookup: (_name, _opts, cb) => cb(null, address, isIP(address)),
    }, res => {
      const out = new Headers();
      for (const name of ["content-type", "content-length", "location"]) {
        const value = res.headers[name];
        if (typeof value === "string") out.set(name, value);
      }
      if (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity") {
        res.destroy();
        reject(new WebImportError("页面编码暂不支持，请使用剪藏插件。", 422));
        return;
      }
      const status = res.statusCode || 502;
      const empty = [204, 205, 304].includes(status);
      if (empty) res.resume();
      resolve(new Response(empty ? null : Readable.toWeb(res) as ReadableStream<Uint8Array>, { status, headers: out }));
    });
    req.on("error", reject);
  });
}

export async function extractPublicPage(url: string, signal: AbortSignal, timeout = 15000): Promise<WebArticle> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  let result;
  try {
    result = await fetchSafeBuffer(url, {
      signal: deadline, timeoutMs: timeout, maxBytes: 3 * 1024 * 1024, maxRedirects: 4,
      allowPrivateNetwork: false,
      publicGet: process.env.LEXITRACE_HOSTED === "1" || process.env.VERCEL ? publicGet : undefined,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; LexiTrace/1.0; +https://read.bigfamily-ai.cn)",
        Accept: "text/html,application/xhtml+xml,text/plain",
      },
      acceptContentType: ct => !ct || /^(text\/(html|plain)|application\/xhtml\+xml)(;|$)/i.test(ct),
    });
  } catch (e) {
    if (e instanceof WebImportError) throw e;
    const code = (e as NodeJS.ErrnoException)?.code;
    const retry = !signal.aborted && (e instanceof HostLookupError || deadline.aborted ||
      ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "EAI_AGAIN"].includes(code || ""));
    if (retry) throw new WebImportError("连接目标网站失败，请稍后重试", 502, true);
    throw new WebImportError(e instanceof Error && !code ? e.message : "无法读取网站，请使用剪藏插件", 502);
  }
  const html = decodePage(result.buffer, result.contentType);
  if (result.contentType.startsWith("text/plain")) {
    const host = new URL(result.url).hostname;
    const paragraphs = html.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!paragraphs.length) throw new WebImportError("网页没有正文", 422);
    return { title: host, author: host, sourceUrl: result.url, paragraphs, meta: {} };
  }
  try {
    return parseHtmlArticle(html, { sourceUrl: result.url });
  } catch (e) {
    throw new WebImportError(e instanceof Error ? e.message : "网页解析失败", 422);
  }
}
