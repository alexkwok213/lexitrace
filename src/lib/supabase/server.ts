import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";

export interface AuthenticatedUser {
  id: string;
  email: string;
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

export async function getAuthenticatedUser(): Promise<{
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>> | null;
  user: AuthenticatedUser | null;
}> {
  const supabase = await createClient();
  if (!supabase) return { supabase: null, user: null };

  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) {
    return { supabase, user: null };
  }

  return {
    supabase,
    user: {
      id: String(data.claims.sub),
      email: typeof data.claims.email === "string" ? data.claims.email : "",
    },
  };
}
