import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";
import { LocalJwtVerifier, parseAccessTokenFromAuthCookies } from "./local-jwt";

let localVerifierInstance: LocalJwtVerifier | null = null;
let localVerifierUrl = "";

function getLocalVerifier(url: string): LocalJwtVerifier {
  if (!localVerifierInstance || localVerifierUrl !== url) {
    localVerifierInstance = new LocalJwtVerifier(`${url}/auth/v1/.well-known/jwks.json`);
    localVerifierUrl = url;
  }
  return localVerifierInstance;
}

function buildBearerSupabaseClient(url: string, publishableKey: string, token: string) {
  return createServerClient(url, publishableKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    cookies: {
      getAll() {
        return [];
      },
      setAll() {},
    },
  });
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  username?: string | null;
}

export async function createClient() {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;

  const cookieStore = await cookies();

  return createServerClient(cfg.url, cfg.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component; middleware refreshes the session.
        }
      },
    },
  });
}

/**
 * Supports both browser cookie sessions and Chrome-extension Bearer access tokens.
 * The returned Supabase client always carries the authenticated user's token so RLS applies.
 */
export async function getAuthenticatedUser(
  request?: Request,
  options?: { skipUsernameLookup?: boolean }
): Promise<{
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>> | null;
  user: AuthenticatedUser | null;
}> {
  const cfg = getSupabaseConfig();
  if (!cfg) return { supabase: null, user: null };

  const authHeader = request?.headers.get("authorization") || "";
  let bearerToken: string | null = null;
  if (authHeader.startsWith("Bearer ")) {
    const raw = authHeader.slice(7).trim();
    if (raw && !raw.startsWith("sb_publishable_") && !raw.startsWith("sb_secret_")) {
      bearerToken = raw;
    }
  }

  // Fast path: verify ES256 access token locally with module-cached JWKS (no network roundtrip)
  const cookieStore = await cookies();
  const candidateToken =
    bearerToken || parseAccessTokenFromAuthCookies(cookieStore.getAll());

  if (candidateToken) {
    const payload = await getLocalVerifier(cfg.url).verify(candidateToken).catch(() => null);
    if (payload && payload.sub) {
      const tokenClient = buildBearerSupabaseClient(cfg.url, cfg.publishableKey, candidateToken);
      const meta = payload.user_metadata || {};
      const metaUsername =
        typeof meta.username === "string" && meta.username.trim() ? meta.username.trim() : null;
      const email = typeof payload.email === "string" ? payload.email : "";
      return {
        supabase: tokenClient,
        user: {
          id: payload.sub,
          email,
          username: options?.skipUsernameLookup
            ? metaUsername
            : await lookupProfileUsername(tokenClient, payload.sub, meta),
        },
      };
    }
  }

  // Fallback path: expired cookie token (refresh via Supabase SSR) or non-local ES256 cases
  if (bearerToken) {
    const tokenClient = buildBearerSupabaseClient(cfg.url, cfg.publishableKey, bearerToken);
    try {
      const { data, error } = await tokenClient.auth.getUser(bearerToken);
      if (!error && data.user) {
        return {
          supabase: tokenClient,
          user: {
            id: data.user.id,
            email: data.user.email || "",
            username: options?.skipUsernameLookup
              ? (typeof data.user.user_metadata?.username === "string"
                  ? data.user.user_metadata.username
                  : null)
              : await lookupProfileUsername(tokenClient, data.user.id, data.user.user_metadata),
          },
        };
      }
    } catch {
      // Fall through to cookie session below.
    }
  }

  const supabase = await createClient();
  if (!supabase) return { supabase: null, user: null };

  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) {
    return { supabase, user: null };
  }

  const userId = String(data.claims.sub);
  const email = typeof data.claims.email === "string" ? data.claims.email : "";
  const claimsMeta =
    data.claims.user_metadata && typeof data.claims.user_metadata === "object"
      ? (data.claims.user_metadata as Record<string, unknown>)
      : undefined;
  const metaUsername =
    claimsMeta && typeof claimsMeta.username === "string" ? claimsMeta.username : null;
  return {
    supabase,
    user: {
      id: userId,
      email,
      username: options?.skipUsernameLookup
        ? metaUsername
        : await lookupProfileUsername(supabase, userId, claimsMeta),
    },
  };
}

export async function lookupProfileUsername(
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  userId: string,
  metadata?: Record<string, unknown> | null
): Promise<string | null> {
  try {
    const { data } = await supabase
      .from("profiles")
      .select("username")
      .eq("user_id", userId)
      .maybeSingle();
    const fromTable = (data as { username?: string } | null)?.username;
    if (fromTable) return fromTable;
  } catch {
    // profiles table may not be migrated yet
  }
  const fromMeta = metadata?.username;
  if (typeof fromMeta === "string" && fromMeta.trim()) return fromMeta.trim();
  return null;
}
