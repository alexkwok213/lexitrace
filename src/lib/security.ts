import { isHostedDeployment } from "@/lib/deployment";
const CHROME_EXTENSION_ORIGIN_RE = /^chrome-extension:\/\/[a-p]{32}$/;

export function isAllowedExtensionOrigin(origin: string | null | undefined): boolean {
  if (!origin || !CHROME_EXTENSION_ORIGIN_RE.test(origin)) return false;
  const allowlistRaw = (process.env.LEXITRACE_EXTENSION_IDS || "").trim();
  if (!allowlistRaw) return true;
  const extId = origin.slice("chrome-extension://".length);
  const allowed = new Set(
    allowlistRaw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  return allowed.has(extId);
}

function headerHost(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-host");
  const raw = (forwarded ? forwarded.split(",")[0] : "") || request.headers.get("host") || "";
  if (raw.trim()) return raw.trim().toLowerCase();
  try {
    return new URL(request.url).host.toLowerCase();
  } catch {
    return "";
  }
}

export function hostnameWithoutPort(host: string): string {
  const trimmed = host.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end >= 0 ? trimmed.slice(1, end) : trimmed.replace(/[[\]]/g, "");
  }
  return trimmed.split(":")[0];
}

export function isLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || h === "127.0.0.1" || h === "::1";
}

/**
 * Local CLI execution is only ever allowed on the user's own machine,
 * reached through localhost. It is never allowed on Vercel or public hosts.
 */
export function isLocalCliAllowed(request?: Request): boolean {
  if (isHostedDeployment()) return false;
  if (process.env.LEXITRACE_DISABLE_LOCAL_CLI === "1") return false;
  if (!request) return false;
  return isLoopbackHostname(hostnameWithoutPort(headerHost(request)));
}

/**
 * Protects local/cookie-authenticated endpoints from cross-site requests
 * (including "simple" no-CORS text/plain POSTs from malicious websites).
 */
export function isSameOriginRequest(
  request: Request,
  options?: { allowExtensionOrigins?: boolean }
): boolean {
  const secFetchSite = (request.headers.get("sec-fetch-site") || "").toLowerCase();
  if (secFetchSite === "cross-site") return false;

  const origin = request.headers.get("origin");
  if (!origin) {
    // Browser cross-origin fetches always include an Origin header; CLI/curl requests may omit it.
    return true;
  }
  if (origin === "null") return false;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    if (originHost === headerHost(request)) return true;
  } catch {
    // Fall through to explicit extension origin handling.
  }

  if (options?.allowExtensionOrigins && isAllowedExtensionOrigin(origin)) {
    return true;
  }
  return false;
}

export function hasJsonContentType(request: Request): boolean {
  const ct = (request.headers.get("content-type") || "").toLowerCase();
  return ct.split(";")[0].trim() === "application/json";
}

export function isExtensionOrSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (isAllowedExtensionOrigin(origin)) return true;
  return isSameOriginRequest(request);
}

export function getAllowedCorsHeaders(
  request: Request,
  methods = "GET, POST, OPTIONS"
): Record<string, string> {
  const origin = request.headers.get("origin");
  const allowed =
    isAllowedExtensionOrigin(origin) || (Boolean(origin) && isSameOriginRequest(request));

  if (!origin || !allowed) {
    return { Vary: "Origin" };
  }
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "3600",
    Vary: "Origin",
  };
}
