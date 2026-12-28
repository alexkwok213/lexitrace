import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildPreReadWarmupItems,
  collectDocTargetExpressions,
  computeArticleMasterySummary,
  isExpressionUsedInText,
} from "../src/lib/learner-flow";
import type { HighlightItem, VocabCard } from "../src/lib/types";

const ROOT = process.cwd();
function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Phase 31: buildPreReadWarmupItems ranks phrases & high-frequency words and excludes saved/mastered", () => {
  const items = buildPreReadWarmupItems({
    paragraphs: [
      "We need to figure out the ubiquitous trade-off in practice.",
      "Another ubiquitous example helps us figure out the system.",
    ],
    pageStart: 0,
    pageEnd: 2,
    dictPhrases: {
      "0": [{ text: "figure out", lemma: "figure out", kind: "phrasal-verb", source: "oxford", meaning: "弄清楚" }],
      "1": [{ text: "figure out", lemma: "figure out", kind: "phrasal-verb", source: "oxford", meaning: "弄清楚" }],
    },
    dictAdvanced: {
      "0": [
        { word: "ubiquitous", lemma: "ubiquitous", shortMeaning: "无处不在的", start: 26, end: 36 },
        { word: "knownword", lemma: "knownword", shortMeaning: "已知词", start: 0, end: 9 },
      ],
      "1": [{ word: "ubiquitous", lemma: "ubiquitous", shortMeaning: "无处不在的", start: 8, end: 18 }],
    },
    savedWordSet: new Set<string>(),
    masteredWordSet: new Set<string>(["knownword"]),
    includeAdvancedWords: true,
    maxItems: 10,
  });

  assert.equal(items.length, 2);
  assert.equal(items[0].label, "figure out");
  assert.equal(items[0].count, 2);
  assert.equal(items[1].label, "ubiquitous");
  assert.equal(items[1].count, 2);
});

test("Phase 31: computeArticleMasterySummary prioritizes unreviewed words then retelling", () => {
  const unreviewed = computeArticleMasterySummary({
    docWordCards: [
      { card: { id: "1", word: "foo", lemma: "foo", meaning: "x", status: "new", srsStage: 0, reviewCount: 0, nextReviewAt: "", createdAt: "" } as VocabCard },
      { card: { id: "2", word: "bar", lemma: "bar", meaning: "y", status: "learning", srsStage: 1, reviewCount: 1, nextReviewAt: "", createdAt: "" } as VocabCard },
    ],
    docSentencesCount: 2,
    hasRetelling: false,
  });
  assert.equal(unreviewed.unreviewedWords, 1);
  assert.equal(unreviewed.nextAction, "review");

  const readyToRetell = computeArticleMasterySummary({
    docWordCards: [
      { card: { id: "1", word: "foo", lemma: "foo", meaning: "x", status: "learning", srsStage: 1, reviewCount: 1, nextReviewAt: "", createdAt: "" } as VocabCard },
    ],
    docSentencesCount: 1,
    hasRetelling: false,
  });
  assert.equal(readyToRetell.nextAction, "retell");
});

test("Phase 31: isExpressionUsedInText matches words, inflections, and phrases", () => {
  assert.equal(isExpressionUsedInText("The author argued that we should iterate quickly.", "iterate"), true);
  assert.equal(isExpressionUsedInText("They are iterating on the design.", "iterate"), true);
  assert.equal(isExpressionUsedInText("We eventually figured out the root cause.", "figure out"), false);
  assert.equal(isExpressionUsedInText("We need to figure out the root cause.", "figure out"), true);
  assert.equal(isExpressionUsedInText("Unrelated sentence.", "ubiquitous"), false);

  const targets = collectDocTargetExpressions(
    "doc-1",
    [
      { id: "c1", word: "ubiquitous", lemma: "ubiquitous", meaning: "无处不在的", status: "new", srsStage: 0, reviewCount: 0, nextReviewAt: "", createdAt: "" } as VocabCard,
    ],
    [
      { id: "h1", documentId: "doc-1", type: "word", selectedText: "ubiquitous", lemma: "ubiquitous", createdAt: "" } as HighlightItem,
    ]
  );
  assert.equal(targets.length, 1);
  assert.equal(targets[0].label, "ubiquitous");
});

test("Phase 31: ReaderView, ConceptsNotesView, and globals.css wire learner-flow features", () => {
  const reader = readFile("src/components/ReaderView.tsx");
  const notes = readFile("src/components/ConceptsNotesView.tsx");
  const css = readFile("src/app/globals.css");

  assert.match(reader, /switchReaderMode/);
  assert.match(reader, /60 秒读前词块热身/);
  assert.match(reader, /防剧透/);
  assert.match(reader, /本篇 2 分钟速通闭环/);
  assert.match(notes, /本篇待激活表达/);
  assert.match(css, /\.blur-spoiler/);
});
