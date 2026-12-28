import type { LocalDictResult } from "./local-dictionary";

const MAX_CACHE_ENTRIES = 250;
const cache = new Map<string, LocalDictResult>();
const inFlight = new Map<string, Promise<LocalDictResult>>();

function normalizeKey(word: string): string {
  return word.trim().toLowerCase().replace(/\s+/g, " ");
}

export function peekDictionaryCache(word: string): LocalDictResult | null {
  const key = normalizeKey(word);
  if (!key) return null;
  const hit = cache.get(key);
  if (!hit) return null;
  // Refresh LRU order
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

export function primeDictionaryCache(word: string, result: LocalDictResult): void {
  const key = normalizeKey(word);
  if (!key) return;
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, result);
}

export function clearDictionaryCache(): void {
  cache.clear();
  inFlight.clear();
}

export async function fetchDictionaryCached(
  word: string,
  fetcher: typeof fetch = fetch
): Promise<LocalDictResult> {
  const key = normalizeKey(word);
  const cached = peekDictionaryCache(key);
  if (cached) return cached;

  const existing = inFlight.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const res = await fetcher(`/api/dictionary?word=${encodeURIComponent(word)}&full=1`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as LocalDictResult;
    primeDictionaryCache(key, data);
    return data;
  })().finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, promise);
  return promise;
}
