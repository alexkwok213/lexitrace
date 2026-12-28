import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  clearDictionaryCache,
  peekDictionaryCache,
  prefetchDictionaryWords,
  primeDictionaryCache,
} from "../src/lib/dict-client-cache";
import type { LocalDictResult } from "../src/lib/local-dictionary";

const ROOT = process.cwd();
function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function makeMockResult(word: string): LocalDictResult {
  return {
    word,
    matchedWord: word,
    found: true,
    source: "builtin-ecdict",
    sourceLabel: "内置离线词典（ECDICT · 跨平台）",
    chineseMeanings: [`${word} 释义`],
    senses: [{ marker: "1.", definition: `${word} 释义`, examples: [] }],
    rawText: `${word} 释义`,
  };
}

test("Phase 34: prefetchDictionaryWords skips cached entries, deduplicates, and respects maxItems", async () => {
  clearDictionaryCache();
  primeDictionaryCache("already", makeMockResult("already"));

  const requested: string[] = [];
  const mockFetch = (async (url: string | URL | Request) => {
    const u = new URL(String(url), "http://localhost");
    const w = u.searchParams.get("word") || "";
    requested.push(w);
    return {
      ok: true,
      status: 200,
      json: async () => makeMockResult(w),
    } as Response;
  }) as unknown as typeof fetch;

  const cancel = prefetchDictionaryWords(
    ["already", "alpha", "ALPHA ", "beta", "gamma", "delta"],
    { maxItems: 2, maxConcurrent: 2, fetcher: mockFetch }
  );

  await new Promise((r) => setTimeout(r, 220));
  cancel();

  assert.deepEqual(requested, ["alpha", "beta"]);
  assert.ok(peekDictionaryCache("alpha"));
  assert.ok(peekDictionaryCache("beta"));
  assert.equal(peekDictionaryCache("gamma"), null);
  clearDictionaryCache();
});

test("Phase 34: server dictionary and phrase-scan routes include bounded LRU caches", () => {
  const dictRoute = readFile("src/app/api/dictionary/route.ts");
  const phraseRoute = readFile("src/app/api/dictionary/phrases/route.ts");
  assert.match(dictRoute, /MAX_SERVER_DICT_CACHE/);
  assert.match(dictRoute, /getCachedDict\(cacheKey\)/);
  assert.match(phraseRoute, /MAX_PHRASE_SCAN_CACHE/);
  assert.match(phraseRoute, /getCachedPhraseScan\(scanCacheKey\)/);
});

test("Phase 34: ReaderView prefetches warmup words and remaining list views use useDeferredValue", () => {
  const reader = readFile("src/components/ReaderView.tsx");
  const history = readFile("src/components/StudyHistoryView.tsx");
  const concepts = readFile("src/components/ConceptsNotesView.tsx");
  const sentences = readFile("src/components/SentencesView.tsx");
  assert.match(reader, /prefetchDictionaryWords\(/);
  assert.match(history, /useDeferredValue\(query\)/);
  assert.match(concepts, /useDeferredValue\(query\)/);
  assert.match(sentences, /useDeferredValue\(query\)/);
});
