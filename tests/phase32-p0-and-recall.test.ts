import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isWordAboveVocabLevel } from "../src/lib/guide-annotations";
import { findHardParagraphIndices, formatClozeMask } from "../src/lib/learner-flow";

const ROOT = process.cwd();
function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Phase 32: cloud sync pulling indicator uses fixed overlay instead of layout-shifting top bar", () => {
  const page = readFile("src/app/app/page.tsx");
  assert.match(page, /fixed bottom-4 right-4 z-40 pointer-events-none/);
  assert.equal(page.includes('className="text-xs text-center py-1 text-[#6e6e73]"'), false);
});

test("Phase 32: hkoup.ts never redirects multi-word phrases like 'up front' to single-word 'front'", () => {
  const hkoup = readFile("src/lib/hkoup.ts");
  assert.match(hkoup, /const isMultiWordKey = \/\[\\s-\]\/\.test\(keyText\.trim\(\)\)/);
  assert.match(hkoup, /if \(!edition && !isMultiWordKey && entryHeads\.length > 0\)/);
  assert.match(hkoup, /const priority = \["OPVD", "OID", "OALD10"/);
});

test("Phase 32: advanced-word filter excludes high-frequency Collins 4-5 words and resolves inflected lemmas", () => {
  assert.equal(isWordAboveVocabLevel([], 4, false, "cet6"), false, "Collins 4-star words are not CET-6 advanced");
  assert.equal(isWordAboveVocabLevel([], 5, false, "ielts"), false, "Collins 5-star words are not IELTS advanced");
  assert.equal(isWordAboveVocabLevel(["gre"], 1, false, "cet6"), true, "GRE 1-star word stays advanced");

  const route = readFile("src/app/api/dictionary/phrases/route.ts");
  assert.match(route, /generateLookupCandidates\(lower\)/);
  assert.match(route, /isKnownAtBase/);
});

test("Phase 32: in-article cloze re-read mask & hard-paragraph triage work cleanly", () => {
  assert.equal(formatClozeMask("ephemeral"), "e·······");
  assert.equal(formatClozeMask("up"), "··");

  const hard = findHardParagraphIndices({
    paragraphs: [
      "Short easy intro.",
      "This paragraph contains two genuinely advanced words like ephemeral and ubiquitous in a complex context.",
      "Another brief line.",
    ],
    pageStart: 0,
    pageEnd: 3,
    dictAdvanced: {
      "1": [
        { word: "ephemeral", lemma: "ephemeral", shortMeaning: "短暂的", start: 58, end: 67 },
        { word: "ubiquitous", lemma: "ubiquitous", shortMeaning: "无处不在的", start: 72, end: 82 },
      ],
    },
    masteredWordSet: new Set<string>(),
  });
  assert.deepEqual(hard, [1]);

  const reader = readFile("src/components/ReaderView.tsx");
  assert.match(reader, /clozeRereadMode/);
  assert.match(reader, /挖空重读/);
  assert.match(reader, /下一难段/);
});
