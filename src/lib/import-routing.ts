import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { isPrivateOrReservedIp } from "./url-safety";
import { extractPublicPage, WebImportError } from "./web-fetch";
import type { WebArticle } from "./html-import";

const overseas = ["openai.com", "anthropic.com", "claude.com", "github.com", "github.io", "medium.com",
  "paulgraham.com", "arxiv.org", "substack.com", "huggingface.co"];
const domestic = ["cn", "qq.com", "weixin.com", "zhihu.com", "36kr.com", "juejin.im", "csdn.net",
  "bilibili.com", "aliyun.com", "baidu.com", "weibo.com", "dajiating.net"];
const matches = (host: string, sites: string[]) =>
  sites.some(site => host === site || host.endsWith("." + site));

export function normalizePageUrl(value: unknown) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.length > 2048) throw new WebImportError("请输入有效的网页链接", 400);
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : "https://" + raw);
  } catch {
    throw new WebImportError("链接格式无效", 400);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) {
    throw new WebImportError("仅支持无账号、密码和自定义端口的 HTTP 或 HTTPS 网页", 400);
  }
  if ((isIP(host) ? isPrivateOrReservedIp(host) : !host.includes(".")) ||
    matches(host, ["localhost", "local", "internal", "lan", "home.arpa"])) {
    throw new WebImportError("不能访问内网、回环或本机地址", 400);
  }
  url.hash = "";
  if (url.href.length > 2048) throw new WebImportError("链接过长", 400);
  return url;
}

export function routeFor(url: URL, extra = "") {
  const host = url.hostname.replace(/\.$/, "");
  if (isIP(host.replace(/^\[|\]$/g, "")) || matches(host, domestic)) return "direct";
  for (const key of url.searchParams.keys()) {
    if (/token|password|secret|api[_-]?key|signature|authorization|^sig$|^code$/i.test(key)) return "direct";
  }
  const sites = extra.split(",").map(site => site.toLowerCase().trim()).filter(Boolean);
  return matches(host, [...overseas, ...sites]) ? "relay" : "auto";
}

export function signature(body: string, timestamp: string, secret: string) {
  return createHmac("sha256", secret).update(timestamp + "\n" + body).digest("hex");
}

export function validSignature(body: string, headers: Headers, secret: string, now = Date.now()) {
  const stamp = headers.get("x-lexi-time") || "";
  const value = headers.get("x-lexi-signature") || "";
  if (secret.length < 32 || !/^\d{13}$/.test(stamp) || Math.abs(now - Number(stamp)) > 60000 ||
      !/^[a-f0-9]{64}$/.test(value)) return false;
  return timingSafeEqual(Buffer.from(value), Buffer.from(signature(body, stamp, secret)));
}

async function fetchRelay(url: string, signal: AbortSignal, origin: string, secret: string): Promise<WebArticle> {
  const target = new URL(origin);
  if (target.protocol !== "https:" || target.origin !== origin || secret.length < 32) {
    throw new WebImportError("海外抓取服务配置有误", 503);
  }
  const body = JSON.stringify({ url });
  const stamp = String(Date.now());
  const res = await fetch(new URL("/api/relay/import-url", target), {
    method: "POST", redirect: "error", cache: "no-store", credentials: "omit",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    headers: { "Content-Type": "application/json", "X-Lexi-Time": stamp,
      "X-Lexi-Signature": signature(body, stamp, secret) },
    body,
  });
  if (!res.ok) {
    if (res.status === 422) throw new WebImportError("未找到可读正文，请使用剪藏插件。", 422);
    throw new WebImportError("海外抓取失败，请稍后重试或使用剪藏插件。", 502);
  }
  const data = await res.json() as WebArticle;
  if (typeof data.title !== "string" || !data.sourceUrl || !Array.isArray(data.paragraphs) ||
      !data.paragraphs.length || !data.paragraphs.every(p => typeof p === "string")) {
    throw new WebImportError("海外服务未返回有效文章", 502);
  }
  normalizePageUrl(data.sourceUrl);
  return data;
}

export async function importPage(url: URL, signal: AbortSignal, env = process.env,
  direct = extractPublicPage, relay = fetchRelay) {
  const origin = env.LEXITRACE_RELAY_ORIGIN?.trim();
  const secret = env.LEXITRACE_RELAY_SECRET || "";
  const mode = origin && env.LEXITRACE_HOSTED === "1" ? routeFor(url, env.LEXITRACE_RELAY_DOMAINS) : "direct";
  if (mode !== "relay") {
    try {
      return { ...await direct(url.href, signal, mode === "auto" ? 6000 : 15000), via: "direct" };
    } catch (error) {
      if (mode !== "auto" || signal.aborted || !(error instanceof WebImportError && error.retryable)) throw error;
    }
  }
  return { ...await relay(url.href, signal, origin!, secret), via: "relay" };
}
