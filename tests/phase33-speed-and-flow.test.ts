import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  clearDictionaryCache,
  fetchDictionaryCached,
  peekDictionaryCache,
} from "../src/lib/dict-client-cache";
import type { LocalDictResult } from "../src/lib/local-dictionary";

const ROOT = process.cwd();
function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Phase 33: dict-client-cache deduplicates concurrent lookups and serves instant cached hits", async () => {
  clearDictionaryCache();
  let calls = 0;
  const mockResult: LocalDictResult = {
    word: "ephemeral",
    matchedWord: "ephemeral",
    found: true,
    source: "builtin-ecdict",
    sourceLabel: "内置离线词典（ECDICT · 跨平台）",
    chineseMeanings: ["adj. 短暂的"],
    senses: [{ marker: "1.", definition: "adj. 短暂的", examples: [] }],
    rawText: "adj. 短暂的",
  };
  const mockFetch = (async () => {
    calls += 1;
    return {
      ok: true,
      status: 200,
      json: async () => mockResult,
    } as Response;
  }) as unknown as typeof fetch;

  const [a, b] = await Promise.all([
    fetchDictionaryCached("Ephemeral", mockFetch),
    fetchDictionaryCached("ephemeral ", mockFetch),
  ]);
  assert.equal(calls, 1, "concurrent calls for same word should deduplicate");
  assert.equal(a.matchedWord, "ephemeral");
  assert.equal(b.matchedWord, "ephemeral");

  const cached = peekDictionaryCache("EPHEMERAL");
  assert.ok(cached);
  const c = await fetchDictionaryCached("ephemeral", mockFetch);
  assert.equal(calls, 1, "subsequent call should hit LRU cache with 0 fetches");
  assert.deepEqual(c.chineseMeanings, ["adj. 短暂的"]);
  clearDictionaryCache();
});

test("Phase 33: ReaderView memoizes warmup/hard paragraphs, uses dict cache, and adds N/H/C/X shortcuts", () => {
  const reader = readFile("src/components/ReaderView.tsx");
  assert.match(reader, /const hardParagraphIndices = useMemo/);
  assert.match(reader, /const preReadWarmupItems = useMemo/);
  assert.match(reader, /peekDictionaryCache\(target\.selectedText\)/);
  assert.match(reader, /fetchDictionaryCached\(target\.selectedText\)/);
  assert.match(reader, /const studying = readerMode === "guide" \|\| pdfGuide/);
  assert.match(reader, /if \(key === "n" && studying/);
  assert.match(reader, /if \(key === "h" && studying/);
  assert.match(reader, /if \(key === "c" && studying/);
  assert.match(reader, /if \(key === "x" && popup && popup\.mode === "word"\)/);
});

test("Phase 33: VocabView and LibraryView use useDeferredValue for jank-free search", () => {
  const vocab = readFile("src/components/VocabView.tsx");
  const lib = readFile("src/components/LibraryView.tsx");
  assert.match(vocab, /useDeferredValue\(query\)/);
  assert.match(vocab, /fetchDictionaryCached\(activeCard\.word\)/);
  assert.match(lib, /useDeferredValue\(query\)/);
});
