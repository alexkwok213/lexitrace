import type { AIProviderProfile, AIProfilesStore, AISettings } from "./types";

export const AI_PROFILES_STORAGE_KEY = "lexitrace.aiProfiles.v1";
export const AI_PROFILES_CHANGED_EVENT = "lexitrace:ai-profiles-changed";
export const AI_PROFILE_ACTIVATE_EVENT = "lexitrace:ai-profile-activate";
export const MAX_AI_PROFILES = 100;

export const DEFAULT_PROFILE_MODEL: Record<AISettings["provider"], string> = {
  gemini: "gemini-2.5-flash",
  "openai-compatible": "gpt-4o-mini",
};

export const DEFAULT_PROFILE_BASE_URL: Record<AISettings["provider"], string> = {
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  "openai-compatible": "https://api.openai.com/v1",
};

export function genProfileId(): string {
  return `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeProvider(raw: unknown): AISettings["provider"] {
  return raw === "gemini" ? "gemini" : "openai-compatible";
}

export function normalizeProfile(raw: unknown): AIProviderProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.baseUrl !== "string") return null;
  const id = typeof obj.id === "string" && obj.id ? obj.id : genProfileId();
  const provider = normalizeProvider(obj.provider);
  const model =
    typeof obj.model === "string" && obj.model.trim()
      ? obj.model.trim()
      : DEFAULT_PROFILE_MODEL[provider];
  return {
    id,
    name: typeof obj.name === "string" && obj.name.trim() ? obj.name.trim().slice(0, 40) : "",
    provider,
    baseUrl: obj.baseUrl.trim().replace(/\/+$/, "") || DEFAULT_PROFILE_BASE_URL[provider],
    model,
    apiKey: typeof obj.apiKey === "string" ? obj.apiKey.trim() : "",
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt
        ? obj.updatedAt
        : new Date().toISOString(),
  };
}

/**
 * Validates and normalizes untrusted profile store payloads (e.g. API bodies or cloud JSONB).
 * Only known fields are kept, string lengths are bounded, and ids are deduplicated.
 */
export function sanitizeAIProfilesStore(
  raw: unknown,
  maxProfiles: number = MAX_AI_PROFILES
): AIProfilesStore {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(obj.profiles) ? obj.profiles : [];
  const seen = new Set<string>();
  const profiles: AIProviderProfile[] = [];

  for (const item of list) {
    const norm = normalizeProfile(item);
    if (!norm) continue;
    const clean: AIProviderProfile = {
      id: norm.id.slice(0, 80),
      name: norm.name.trim().slice(0, 40),
      provider: norm.provider,
      baseUrl: norm.baseUrl.slice(0, 600),
      model: norm.model.slice(0, 200),
      apiKey: norm.apiKey.slice(0, 4096),
      updatedAt: norm.updatedAt || new Date(0).toISOString(),
    };
    if (!clean.id || seen.has(clean.id)) continue;
    seen.add(clean.id);
    profiles.push(clean);
    if (profiles.length >= maxProfiles) break;
  }

  const rawActive = typeof obj.activeId === "string" ? obj.activeId.slice(0, 80) : "";
  const activeId =
    rawActive && profiles.some((p) => p.id === rawActive) ? rawActive : null;

  return { activeId, profiles };
}

function profileTimestamp(p: AIProviderProfile): number {
  const t = Date.parse(p.updatedAt || "");
  return Number.isFinite(t) ? t : 0;
}

/**
 * Merges two profile stores by profile id so local-only and cloud-only profiles are both kept.
 * - Newer `updatedAt` wins on conflict.
 * - On equal timestamps, a profile carrying an API key beats an empty-key version of itself.
 * - Preserves local order first, then appends cloud-only profiles in their remote order.
 */
export function mergeAIProfilesStore(
  local: AIProfilesStore,
  remote: AIProfilesStore
): AIProfilesStore {
  const cleanLocal = sanitizeAIProfilesStore(local, MAX_AI_PROFILES * 2);
  const cleanRemote = sanitizeAIProfilesStore(remote, MAX_AI_PROFILES * 2);

  const remoteById = new Map(cleanRemote.profiles.map((p) => [p.id, p]));
  const used = new Set<string>();
  const merged: AIProviderProfile[] = [];

  const pickWinner = (a: AIProviderProfile, b: AIProviderProfile | undefined): AIProviderProfile => {
    if (!b) return a;
    const ta = profileTimestamp(a);
    const tb = profileTimestamp(b);
    if (ta > tb) return a;
    if (tb > ta) return b;
    if (a.apiKey.trim() && !b.apiKey.trim()) return a;
    if (b.apiKey.trim() && !a.apiKey.trim()) return b;
    return a;
  };

  for (const lp of cleanLocal.profiles) {
    if (used.has(lp.id)) continue;
    used.add(lp.id);
    merged.push(pickWinner(lp, remoteById.get(lp.id)));
  }
  for (const rp of cleanRemote.profiles) {
    if (used.has(rp.id)) continue;
    used.add(rp.id);
    merged.push(rp);
  }

  const capped = merged.slice(0, MAX_AI_PROFILES);
  const ids = new Set(capped.map((p) => p.id));
  const activeId =
    (cleanRemote.activeId && ids.has(cleanRemote.activeId) ? cleanRemote.activeId : null) ||
    (cleanLocal.activeId && ids.has(cleanLocal.activeId) ? cleanLocal.activeId : null) ||
    capped[0]?.id ||
    null;

  return { activeId, profiles: capped };
}

export function suggestProfileName(
  provider: AISettings["provider"],
  baseUrl: string
): string {
  const url = (baseUrl || "").toLowerCase();
  if (provider === "gemini" || url.includes("generativelanguage.googleapis.com")) return "Gemini";
  if (url.includes("deepseek.com")) return "DeepSeek";
  if (url.includes("moonshot.cn") || url.includes("moonshot.ai")) return "Kimi";
  if (url.includes("dashscope.aliyuncs.com")) return "通义千问";
  if (url.includes("openrouter.ai")) return "OpenRouter";
  if (url.includes("siliconflow.cn")) return "硅基流动";
  if (url.includes("bigmodel.cn")) return "智谱 GLM";
  if (url.includes("api.openai.com")) return "OpenAI";
  try {
    const host = new URL(baseUrl).hostname.replace(/^api\./, "");
    return host || "自定义接口";
  } catch {
    return "自定义接口";
  }
}

export function uniqueProfileName(
  desired: string,
  profiles: { name: string; id?: string }[],
  excludeId?: string
): string {
  const base = desired.trim().slice(0, 36) || "自定义接口";
  const taken = new Set(
    profiles.filter((p) => (excludeId !== undefined ? p.id !== excludeId : true)).map((p) => p.name.trim().toLowerCase())
  );
  if (!taken.has(base.toLowerCase())) return base;
  let i = 2;
  while (taken.has(`${base} ${i}`.toLowerCase())) i++;
  return `${base} ${i}`;
}

export function upsertProfileInStore(
  store: AIProfilesStore,
  profile: Partial<AIProviderProfile>
): AIProfilesStore {
  const clean = normalizeProfile(profile);
  if (!clean) return store;
  const exists = store.profiles.some((p) => p.id === clean.id);
  const nextName =
    clean.name.trim() ||
    uniqueProfileName(
      suggestProfileName(clean.provider, clean.baseUrl),
      store.profiles,
      clean.id
    );
  const nextProfile = { ...clean, name: nextName, updatedAt: new Date().toISOString() };
  const profiles = exists
    ? store.profiles.map((p) => (p.id === clean.id ? nextProfile : p))
    : [...store.profiles, nextProfile];
  const activeId =
    store.activeId && profiles.some((p) => p.id === store.activeId) ? store.activeId : null;
  return { activeId, profiles };
}

export function removeProfileFromStore(store: AIProfilesStore, id: string): AIProfilesStore {
  const profiles = store.profiles.filter((p) => p.id !== id);
  const activeId =
    store.activeId && store.profiles.some((p) => p.id === store.activeId && p.id !== id)
      ? store.activeId
      : profiles[0]?.id ?? null;
  return { activeId, profiles };
}

export function profileToAISettings(profile: AIProviderProfile, base: AISettings): AISettings {
  return {
    ...base,
    provider: profile.provider,
    baseUrl: profile.baseUrl,
    model: profile.model,
    apiKey: profile.apiKey,
  };
}

export function loadAIProfilesStore(fallbackSettings?: AISettings | null): AIProfilesStore {
  if (typeof window === "undefined") return { activeId: null, profiles: [] };
  try {
    const raw = window.localStorage.getItem(AI_PROFILES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AIProfilesStore>;
      if (parsed && Array.isArray(parsed.profiles)) {
        const profiles = parsed.profiles
          .map(normalizeProfile)
          .filter((p): p is AIProviderProfile => Boolean(p));
        const activeId =
          typeof parsed.activeId === "string" && profiles.some((p) => p.id === parsed.activeId)
            ? parsed.activeId
            : profiles[0]?.id ?? null;
        return { activeId, profiles };
      }
    }
  } catch {
    // ignore corrupt storage
  }

  // First-run migration: preserve an existing single API configuration as a saved profile.
  if (fallbackSettings && fallbackSettings.apiKey.trim()) {
    const profile: AIProviderProfile = {
      id: genProfileId(),
      name: suggestProfileName(fallbackSettings.provider, fallbackSettings.baseUrl),
      provider: normalizeProvider(fallbackSettings.provider),
      baseUrl: fallbackSettings.baseUrl || DEFAULT_PROFILE_BASE_URL[fallbackSettings.provider],
      model: fallbackSettings.model || DEFAULT_PROFILE_MODEL[fallbackSettings.provider],
      apiKey: fallbackSettings.apiKey,
      updatedAt: new Date().toISOString(),
    };
    const store: AIProfilesStore = { activeId: profile.id, profiles: [profile] };
    saveAIProfilesStore(store);
    return store;
  }

  return { activeId: null, profiles: [] };
}

export function saveAIProfilesStore(store: AIProfilesStore): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AI_PROFILES_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // storage quota errors ignored
  }
  try {
    window.dispatchEvent(new CustomEvent<AIProfilesStore>(AI_PROFILES_CHANGED_EVENT, { detail: store }));
  } catch {
    // ignore
  }
}

export function requestActivateAIProfile(id: string): void {
  if (typeof window === "undefined") return;
  const store = loadAIProfilesStore();
  if (!store.profiles.some((p) => p.id === id)) return;
  saveAIProfilesStore({ ...store, activeId: id });
  window.dispatchEvent(new CustomEvent<{ id: string }>(AI_PROFILE_ACTIVATE_EVENT, { detail: { id } }));
}
