export interface LocalJwtPayload {
  sub: string;
  email?: string;
  exp?: number;
  aud?: string | string[];
  user_metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

function decodeBase64UrlBytes(part: string): Uint8Array {
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeBase64UrlText(part: string): string {
  return new TextDecoder().decode(decodeBase64UrlBytes(part));
}

function decodeSegmentJson(part: string): Record<string, unknown> | null {
  try {
    const obj = JSON.parse(decodeBase64UrlText(part));
    return obj && typeof obj === "object" ? (obj as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Extracts the Supabase access token from `sb-<ref>-auth-token` cookies,
 * handling @supabase/ssr's optional `base64-` encoding and `.0`/`.1` chunking.
 */
export function parseAccessTokenFromAuthCookies(
  cookies: { name: string; value: string }[]
): string | null {
  const baseMatch: { value: string }[] = [];
  const chunks: { index: number; value: string }[] = [];

  for (const c of cookies) {
    const mBase = c.name.match(/^sb-[^-]+-auth-token$/);
    if (mBase) {
      baseMatch.push({ value: c.value });
      continue;
    }
    const mChunk = c.name.match(/^sb-[^-]+-auth-token\.(\d+)$/);
    if (mChunk) {
      chunks.push({ index: Number(mChunk[1]), value: c.value });
    }
  }

  let joined = "";
  if (chunks.length > 0) {
    chunks.sort((a, b) => a.index - b.index);
    joined = chunks.map((c) => c.value).join("");
  } else if (baseMatch.length > 0) {
    joined = baseMatch[0].value;
  } else {
    return null;
  }

  try {
    try {
      joined = decodeURIComponent(joined);
    } catch {
      // already decoded
    }

    if (joined.startsWith("eyJ")) return joined;

    if (joined.startsWith("base64-")) {
      joined = decodeBase64UrlText(joined.slice(7));
    }

    const parsed = JSON.parse(joined) as unknown;
    if (Array.isArray(parsed) && typeof parsed[0] === "string") {
      return parsed[0].startsWith("eyJ") ? parsed[0] : null;
    }
    if (parsed && typeof parsed === "object" && "access_token" in parsed) {
      const t = (parsed as { access_token?: unknown }).access_token;
      return typeof t === "string" && t.startsWith("eyJ") ? t : null;
    }
    return null;
  } catch {
    return null;
  }
}

interface JwkItem {
  kty?: string;
  kid?: string;
  alg?: string;
  crv?: string;
  x?: string;
  y?: string;
}

export class LocalJwtVerifier {
  private keys = new Map<string, CryptoKey>();
  private singleKey: CryptoKey | null = null;
  private expiresAt = 0;
  private inFlight: Promise<void> | null = null;
  private lastForcedAt = 0;
  private readonly jwksUrl: string;
  private readonly cacheTtlMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(jwksUrl: string, options?: { cacheTtlMs?: number; fetchImpl?: typeof fetch }) {
    this.jwksUrl = jwksUrl;
    this.cacheTtlMs = options?.cacheTtlMs ?? 10 * 60 * 1000;
    this.fetchImpl = options?.fetchImpl || fetch;
  }

  private async loadKeys(force = false): Promise<void> {
    if (!force && this.keys.size > 0 && Date.now() < this.expiresAt) return;
    if (this.inFlight) return this.inFlight;
    if (force && Date.now() - this.lastForcedAt < 30_000) return;
    if (force) this.lastForcedAt = Date.now();

    const task = (async () => {
      try {
        const res = await this.fetchImpl(this.jwksUrl, {
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return;
        const body = (await res.json()) as { keys?: JwkItem[] };
        const list = Array.isArray(body.keys) ? body.keys : [];
        const next = new Map<string, CryptoKey>();
        let firstKey: CryptoKey | null = null;
        for (const jwk of list) {
          if (jwk.kty !== "EC" || (jwk.alg && jwk.alg !== "ES256")) continue;
          if (!jwk.x || !jwk.y) continue;
          try {
            const key = await globalThis.crypto.subtle.importKey(
              "jwk",
              { kty: "EC", crv: jwk.crv || "P-256", x: jwk.x, y: jwk.y },
              { name: "ECDSA", namedCurve: "P-256" },
              false,
              ["verify"]
            );
            const kid = jwk.kid || "__default__";
            next.set(kid, key);
            if (!firstKey) firstKey = key;
          } catch {
            // skip malformed key
          }
        }
        if (next.size > 0) {
          this.keys = next;
          this.singleKey = next.size === 1 ? firstKey : null;
          this.expiresAt = Date.now() + this.cacheTtlMs;
        }
      } catch {
        // Keep existing keys on network errors; retry later
        this.expiresAt = Date.now() + 10_000;
      }
    })();

    this.inFlight = task;
    try {
      await task;
    } finally {
      this.inFlight = null;
    }
  }

  async verify(token: string): Promise<LocalJwtPayload | null> {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const header = decodeSegmentJson(parts[0]) as { alg?: string; kid?: string } | null;
    const payload = decodeSegmentJson(parts[1]) as LocalJwtPayload | null;
    if (!header || header.alg !== "ES256" || !payload || typeof payload.sub !== "string") {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;

    const audList = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
    if (!audList.includes("authenticated")) return null;

    await this.loadKeys();
    const kid = header.kid || "__default__";
    let key = this.keys.get(kid) || (this.singleKey && !header.kid ? this.singleKey : null);
    if (!key && header.kid) {
      await this.loadKeys(true);
      key = this.keys.get(kid) || null;
    }
    if (!key) return null;

    try {
      const sig = decodeBase64UrlBytes(parts[2]);
      const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
      const ok = await globalThis.crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        sig as unknown as BufferSource,
        data as unknown as BufferSource
      );
      return ok ? payload : null;
    } catch {
      return null;
    }
  }
}
