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
