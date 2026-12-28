import type { LocalDictResult } from "./local-dictionary";
import type { OxfordEntry } from "./hkoup";

const MAX_CACHE_ENTRIES = 250;
const MAX_EDITION_ENTRIES = 160;
const cache = new Map<string, LocalDictResult>();
const inFlight = new Map<string, Promise<LocalDictResult>>();
const editionCache = new Map<string, OxfordEntry>();
const editionInFlight = new Map<string, Promise<OxfordEntry>>();

function normalizeKey(word: string): string {
  return word.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeEditionKey(word: string, edition: string): string {
  return `${normalizeKey(word)}::${edition.trim().toUpperCase()}`;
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

export function peekOxfordEditionCache(word: string, edition: string): OxfordEntry | null {
  const key = normalizeEditionKey(word, edition);
  if (!key || key.startsWith("::")) return null;
  const hit = editionCache.get(key);
  if (!hit) return null;
  editionCache.delete(key);
  editionCache.set(key, hit);
  return hit;
}

export function primeOxfordEditionCache(word: string, edition: string, entry: OxfordEntry): void {
  const key = normalizeEditionKey(word, edition);
  if (!key || key.startsWith("::")) return;
  if (editionCache.has(key)) {
    editionCache.delete(key);
  } else if (editionCache.size >= MAX_EDITION_ENTRIES) {
    const oldest = editionCache.keys().next().value;
    if (oldest !== undefined) editionCache.delete(oldest);
  }
  editionCache.set(key, entry);
}

let cacheHits = 0;
let cacheMisses = 0;
let coalescedHits = 0;
export const DICT_CACHE_REVISION = "2026.12.28-p115";

export function getDictionaryCacheStats(): {
  entries: number;
  editions: number;
  inFlight: number;
  hits: number;
  misses: number;
  coalesced: number;
  activeRevision: string;
} {
  return {
    entries: cache.size,
    editions: editionCache.size,
    inFlight: inFlight.size + editionInFlight.size,
    hits: cacheHits,
    misses: cacheMisses,
    coalesced: coalescedHits,
    activeRevision: DICT_CACHE_REVISION,
  };
}

export function clearDictionaryCache(): void {
  cache.clear();
  inFlight.clear();
  editionCache.clear();
  editionInFlight.clear();
  cacheHits = 0;
  cacheMisses = 0;
  coalescedHits = 0;
}

export async function fetchDictionaryCached(
  word: string,
  fetcher: typeof fetch = fetch
): Promise<LocalDictResult> {
  const key = normalizeKey(word);
  const cached = peekDictionaryCache(key);
  if (cached) {
    cacheHits += 1;
    return cached;
  }

  const existing = inFlight.get(key);
  if (existing) {
    coalescedHits += 1;
    return existing;
  }

  cacheMisses += 1;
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

export async function fetchOxfordEditionCached(
  word: string,
  edition: string,
  options?: { signal?: AbortSignal; fetcher?: typeof fetch }
): Promise<OxfordEntry> {
  const key = normalizeEditionKey(word, edition);
  const cached = peekOxfordEditionCache(word, edition);
  if (cached) return cached;

  const existing = editionInFlight.get(key);
  if (existing) return existing;

  const fetcher = options?.fetcher ?? fetch;
  const promise = (async () => {
    const query = new URLSearchParams({ word, edition });
    const res = await fetcher(`/api/dictionary?${query}`, { signal: options?.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as OxfordEntry;
    primeOxfordEditionCache(word, edition, data);
    return data;
  })().finally(() => {
    editionInFlight.delete(key);
  });

  editionInFlight.set(key, promise);
  return promise;
}

export function prefetchDictionaryWords(
  words: string[],
  options?: {
    maxItems?: number;
    maxConcurrent?: number;
    fetcher?: typeof fetch;
  }
): () => void {
  const maxItems = options?.maxItems ?? 6;
  const maxConcurrent = Math.max(1, options?.maxConcurrent ?? 2);
  const fetcher = options?.fetcher ?? fetch;
  let cancelled = false;

  const seen = new Set<string>();
  const queue: string[] = [];
  for (const raw of words) {
    const trimmed = raw.trim();
    const key = normalizeKey(trimmed);
    if (!key || seen.has(key) || peekDictionaryCache(key) || inFlight.has(key)) continue;
    seen.add(key);
    queue.push(trimmed);
    if (queue.length >= maxItems) break;
  }

  if (queue.length === 0) return () => {};

  const runQueue = async () => {
    let cursor = 0;
    const worker = async () => {
      while (!cancelled && cursor < queue.length) {
        const word = queue[cursor++];
        try {
          await fetchDictionaryCached(word, fetcher);
        } catch {
          // Non-blocking background prefetch
        }
      }
    };
    const workers = Array.from({ length: Math.min(maxConcurrent, queue.length) }, () => worker());
    await Promise.all(workers);
  };

  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    const idleId = window.requestIdleCallback(() => {
      if (!cancelled) void runQueue();
    });
    return () => {
      cancelled = true;
      window.cancelIdleCallback?.(idleId);
    };
  }

  const timer = setTimeout(() => {
    if (!cancelled) void runQueue();
  }, 150);
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}
