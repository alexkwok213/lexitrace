import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { isHostedDeployment } from "./deployment";

export interface SafeUrlOptions {
  /** Allow private LAN / localhost targets (only for user-configured local AI or local dev). */
  allowPrivateNetwork?: boolean;
  /** Require https:// URLs even for public targets. */
  requireHttps?: boolean;
  /** Allow non-80/443 ports. Only honored together with allowPrivateNetwork. */
  allowCustomPort?: boolean;
}

export function isLinkLocalOrUnspecifiedIp(ip: string): boolean {
  let clean = ip.trim().toLowerCase();
  if (clean.startsWith("::ffff:")) clean = clean.slice(7);
  const ver = isIP(clean);
  if (ver === 4) {
    const [a, b] = clean.split(".").map(Number);
    return a === 0 || (a === 169 && b === 254);
  }
  if (ver === 6) {
    if (clean === "::" || clean === "::0") return true;
    if (/^(fe[89ab]|fe[89ab]:)/i.test(clean)) return true;
    if (clean.startsWith("fe8") || clean.startsWith("fe9") || clean.startsWith("fea") || clean.startsWith("feb")) {
      return true;
    }
    return false;
  }
  return true;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  let clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (clean.startsWith("::ffff:") && isIP(clean.slice(7)) === 4) clean = clean.slice(7);

  // Handle IPv4-mapped IPv6 written in hex form, e.g. ::ffff:7f00:1
  const mappedHex = clean.match(/^(?:::|0:0:0:0:0:)ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (mappedHex) {
    const n1 = parseInt(mappedHex[1], 16);
    const n2 = parseInt(mappedHex[2], 16);
    clean = `${(n1 >> 8) & 255}.${n1 & 255}.${(n2 >> 8) & 255}.${n2 & 255}`;
  }

  const ver = isIP(clean);
  if (ver === 4) {
    const [a, b, c] = clean.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 192 && b === 88 && c === 99) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
    return false;
  }

  if (ver === 6) {
    if (clean === "::" || clean === "::1" || clean === "::0" || clean === "0:0:0:0:0:0:0:1") return true;
    const firstGroup = parseInt(clean.split(":")[0] || "0", 16);
    // Only globally routed unicast addresses are valid public fetch targets.
    if (firstGroup < 0x2000 || firstGroup > 0x3fff || firstGroup === 0x2002) return true;
    if (clean.startsWith("2001:db8:") || clean.startsWith("2001:0db8:")) return true;
    if (clean.startsWith("100::") || clean.startsWith("100:0:")) return true; // discard-only
    if (clean.startsWith("64:ff9b:1:")) return true;
    return false;
  }
  return true;
}

function isLocalDnsName(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local");
}

export async function assertSafeRemoteUrl(
  rawUrl: string,
  options?: SafeUrlOptions
): Promise<URL> {
  return (await resolveSafeRemoteUrl(rawUrl, options)).url;
}

export class HostLookupError extends Error {}

async function resolveSafeRemoteUrl(rawUrl: string, options?: SafeUrlOptions) {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("链接格式无效");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("仅支持 http:// 或 https:// 链接");
  }
  if (url.username || url.password) {
    throw new Error("链接不能包含用户名或密码");
  }
  if (options?.requireHttps && url.protocol !== "https:") {
    throw new Error("请使用 https:// 安全链接");
  }

  const allowPrivate = Boolean(options?.allowPrivateNetwork);
  if (url.port && url.port !== "80" && url.port !== "443") {
    if (!allowPrivate || !options?.allowCustomPort) {
      throw new Error("该链接端口不在允许范围内");
    }
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (!allowPrivate && isLocalDnsName(hostname)) throw new Error("不能访问内网、回环或本机地址");
  let addresses: { address: string }[] = [];
  if (isIP(hostname)) {
    addresses = [{ address: hostname }];
  } else {
    try {
      addresses = await lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new HostLookupError(`无法解析域名：${hostname}`);
    }
  }
  if (addresses.length === 0) {
    throw new Error(`域名没有可连接的 IP 地址：${hostname}`);
  }

  for (const { address } of addresses) {
    // Cloud metadata / link-local / 0.0.0.0 are never allowed, even on localhost.
    if (isLinkLocalOrUnspecifiedIp(address)) {
      throw new Error("目标地址属于保留网段，已拦截");
    }
    if (!allowPrivate && isPrivateOrReservedIp(address)) {
      throw new Error("不能访问内网、回环或本机地址");
    }
  }

  return { url, address: (addresses.find(a => isIP(a.address) === 4) || addresses[0]).address };
}

function mergeAbortSignals(signals: AbortSignal[]): AbortSignal {
  if (typeof AbortSignal.any === "function") return AbortSignal.any(signals);
  const controller = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      controller.abort(s.reason);
      break;
    }
    s.addEventListener("abort", () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

function pinnedHttpFetch(
  url: URL,
  address: string,
  opts: {
    method: string;
    headers?: Record<string, string>;
    body?: string | Uint8Array;
    signal: AbortSignal;
  }
): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    const reqFn = url.protocol === "https:" ? httpsRequest : httpRequest;
    const family = isIP(address);
    const req = reqFn(
      url,
      {
        method: opts.method,
        headers: opts.headers,
        signal: opts.signal,
        agent: false,
        family,
        lookup: (_name, _o, cb) => cb(null, address, family),
      },
      (res) => {
        const out = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (typeof v === "string") out.set(k, v);
          else if (Array.isArray(v)) out.set(k, v.join(", "));
        }
        const status = res.statusCode || 502;
        const empty = [204, 205, 304].includes(status);
        if (empty) res.resume();
        resolve(
          new Response(
            empty ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>),
            { status, headers: out }
          )
        );
      }
    );
    req.on("error", reject);
    if (opts.body != null) {
      req.write(typeof opts.body === "string" ? opts.body : Buffer.from(opts.body));
    }
    req.end();
  });
}

export async function fetchSafeBuffer(
  rawUrl: string,
  options?: SafeUrlOptions & {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Uint8Array;
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
    publicGet?: (url: URL, address: string, headers: Record<string, string>, signal: AbortSignal) => Promise<Response>;
    signal?: AbortSignal;
    acceptContentType?: (contentType: string) => boolean;
  }
): Promise<{ url: string; status: number; contentType: string; buffer: Buffer }> {
  let target = await resolveSafeRemoteUrl(rawUrl, options);
  const maxRedirects = options?.maxRedirects ?? 4;
  const timeoutMs = options?.timeoutMs ?? 15000;
  const maxBytes = options?.maxBytes ?? 4 * 1024 * 1024;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const current = target.url.toString();
    const method = options?.method || "GET";
    const signal = options?.signal
      ? mergeAbortSignals([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);

    const usePinned = !options?.publicGet && !options?.allowPrivateNetwork && isHostedDeployment();
    const res = options?.publicGet
      ? await options.publicGet(target.url, target.address, options.headers || {}, signal)
      : usePinned
      ? await pinnedHttpFetch(target.url, target.address, {
          method,
          headers: options?.headers,
          body: options?.body,
          signal,
        })
      : await fetch(current, {
          method,
          headers: options?.headers,
          body:
            options?.body == null
              ? undefined
              : typeof options.body === "string"
                ? options.body
                : new Uint8Array(options.body),
          redirect: "manual",
          signal,
          cache: "no-store",
        });

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      await res.body?.cancel();
      if (hop === maxRedirects) throw new Error("重定向次数过多");
      const location = res.headers.get("location");
      if (!location) throw new Error("重定向缺少目标地址");
      target = await resolveSafeRemoteUrl(new URL(location, current).toString(), options);
      continue;
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`上游服务返回 HTTP ${res.status}`);
    }
    if (options?.acceptContentType && !options.acceptContentType(contentType)) {
      await res.body?.cancel();
      throw new Error(`不支持的内容类型：${contentType.split(";")[0] || "unknown"}`);
    }

    const declared = Number(res.headers.get("content-length") || "0");
    if (declared > maxBytes) {
      await res.body?.cancel();
      throw new Error("响应内容过大，已中止下载");
    }

    if (!res.body) {
      return { url: current, status: res.status, contentType, buffer: Buffer.alloc(0) };
    }

    const reader = res.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            throw new Error("响应内容超过大小限制");
          }
          chunks.push(Buffer.from(value));
        }
      }
    } finally {
      reader.releaseLock();
    }

    return { url: current, status: res.status, contentType, buffer: Buffer.concat(chunks, total) };
  }

  throw new Error("请求失败");
}

export async function fetchSafeText(
  rawUrl: string,
  options?: Parameters<typeof fetchSafeBuffer>[1]
): Promise<{ url: string; status: number; contentType: string; text: string }> {
  const result = await fetchSafeBuffer(rawUrl, {
    ...options,
    acceptContentType:
      options?.acceptContentType ||
      ((ct: string) =>
        !ct ||
        ct.includes("text/") ||
        ct.includes("json") ||
        ct.includes("xml") ||
        ct.includes("html")),
  });
  return { ...result, text: result.buffer.toString("utf-8") };
}

export { isSafeImageSource } from "./media-blocks";
