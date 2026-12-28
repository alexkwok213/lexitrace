import type { SupabaseClient } from "@supabase/supabase-js";
import { sanitizeAIProfilesStore } from "../ai-profiles";
import { decryptSecret, encryptSecret } from "../secret-crypto";
import type { AIProfilesStore } from "../types";

interface UserAIProfilesRow {
  user_id: string;
  profiles: unknown;
  active_id: string | null;
  updated_at: string;
}

interface DbErrorLike {
  code?: string | null;
  message?: string | null;
}

export function isMissingAIProfilesTableError(error: DbErrorLike | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const msg = error.message || "";
  return /user_ai_profiles/i.test(msg) && /does not exist|schema cache|could not find/i.test(msg);
}

export async function readCloudAIProfilesStore(
  supabase: SupabaseClient,
  userId: string
): Promise<{
  store: AIProfilesStore | null;
  updatedAt: string | null;
  tableMissing: boolean;
  error: string | null;
}> {
  const { data, error } = await supabase
    .from("user_ai_profiles")
    .select("user_id, profiles, active_id, updated_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    if (isMissingAIProfilesTableError(error)) {
      return { store: null, updatedAt: null, tableMissing: true, error: null };
    }
    return { store: null, updatedAt: null, tableMissing: false, error: error.message || "读取失败" };
  }
  if (!data) {
    return { store: { activeId: null, profiles: [] }, updatedAt: null, tableMissing: false, error: null };
  }

  const row = data as UserAIProfilesRow;
  const sanitized = sanitizeAIProfilesStore({ profiles: row.profiles, activeId: row.active_id });
  const decryptedStore: AIProfilesStore = {
    ...sanitized,
    profiles: sanitized.profiles.map((p) => ({
      ...p,
      apiKey: p.apiKey ? decryptSecret(p.apiKey) : "",
    })),
  };
  return {
    store: decryptedStore,
    updatedAt: row.updated_at || null,
    tableMissing: false,
    error: null,
  };
}

export async function writeCloudAIProfilesStore(
  supabase: SupabaseClient,
  userId: string,
  store: AIProfilesStore
): Promise<{ updatedAt: string; tableMissing: boolean; error: string | null }> {
  const clean = sanitizeAIProfilesStore(store);
  const encryptedProfiles = clean.profiles.map((p) => ({
    ...p,
    apiKey: p.apiKey ? encryptSecret(p.apiKey) : "",
  }));
  const payload = {
    user_id: userId,
    profiles: encryptedProfiles,
    active_id: clean.activeId,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("user_ai_profiles")
    .upsert(payload, { onConflict: "user_id" })
    .select("updated_at")
    .maybeSingle();

  if (error) {
    if (isMissingAIProfilesTableError(error)) {
      return { updatedAt: "", tableMissing: true, error: null };
    }
    return { updatedAt: "", tableMissing: false, error: error.message || "保存失败" };
  }

  const updatedAt =
    (data && typeof (data as { updated_at?: unknown }).updated_at === "string"
      ? String((data as { updated_at: string }).updated_at)
      : "") || payload.updated_at;

  return { updatedAt, tableMissing: false, error: null };
}
