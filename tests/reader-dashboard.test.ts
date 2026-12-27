import assert from "node:assert/strict";
import test from "node:test";
import { computeReaderStats, extractVocabProfileInput } from "../src/lib/reader-stats";
import { evaluateVocabProfile } from "../src/lib/vocab-profile";
import type { KnowledgeState } from "../src/lib/types";

function makeBaseState(): KnowledgeState {
  return {
    documents: [],
    highlights: [],
    vocabCards: [],
    concepts: [],
    cornellNotes: [],
    chatsByDoc: {},
    lookupHistory: [],
    readingProgress: {},
    customSkills: [],
    settings: {
      provider: "openai-compatible",
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
    },
  };
}

test("importing unread docs does not fabricate a reading streak", () => {
  const state = makeBaseState();
  const now = new Date().toISOString();
  state.documents.push({
    id: "doc-1",
    title: "Unread Essay",
    kind: "article",
    status: "unread",
    bookmarked: false,
    tags: ["AI"],
    paragraphs: ["This is an unread English paragraph with several words."],
    meta: { category: "人工智能" },
    createdAt: now,
    updatedAt: now,
  });

  const stats = computeReaderStats(state);
  assert.equal(stats.currentStreak, 0);
  assert.equal(stats.totalWordsRead, 0);
  assert.equal(stats.quests.find((q) => q.id === "quest-read")?.done, false);
});

test("small zero-lookup sample does not inflate estimated vocabulary", () => {
  const smallSample = [
    "serendipity",
    "ephemeral",
    "ubiquitous",
    "paradigm",
    "resilient",
    "nuance",
    "deliberate",
    "curiosity",
    "algorithm",
    "architecture",
  ];
  const res = evaluateVocabProfile({
    masteredWords: [],
    learningWords: [],
    encounteredWords: smallSample,
    totalWordsRead: 400,
  });

  assert.equal(res.available, true);
  assert.equal(res.estimatedVocab.confidence, "low");
  assert.equal(res.estimatedVocab.point, res.estimatedVocab.directKnown);
  assert.ok(res.estimatedVocab.point <= smallSample.length);
  assert.ok(res.bands.some((b) => b.id === "ielts" && b.total > 0));
  assert.ok(res.bands.some((b) => b.id === "toefl" && b.total > 0));
});

test("extractVocabProfileInput excludes learning words and respects reading progress", () => {
  const state = makeBaseState();
  const now = new Date().toISOString();
  state.documents.push({
    id: "doc-2",
    title: "Test Article",
    kind: "article",
    status: "reading",
    bookmarked: false,
    tags: [],
    paragraphs: [
      "Artificial intelligence transforms engineering workflows rapidly.",
      "This unread second paragraph contains xylophone and quixotic.",
    ],
    createdAt: now,
    updatedAt: now,
  });
  state.readingProgress["doc-2"] = {
    documentId: "doc-2",
    lastParagraphIndex: 0,
    maxParagraphIndex: 0,
    progressPercent: 10,
    totalReadingSeconds: 45,
    lastReadAt: now,
    openCount: 1,
  };
  state.vocabCards.push({
    id: "vc-1",
    word: "rapidly",
    lemma: "rapidly",
    meaning: "迅速地",
    bookmarked: false,
    status: "learning",
    srsStage: 1,
    nextReviewAt: now,
    reviewCount: 0,
    createdAt: now,
  });

  const input = extractVocabProfileInput(state);
  assert.ok(input.encounteredWords.includes("artificial"));
  assert.ok(!input.encounteredWords.includes("rapidly"));
  assert.ok(!input.encounteredWords.includes("xylophone"));
  assert.ok(input.learningWords.includes("rapidly"));
});

test("evaluateVocabProfile returns matched vocabWords per exam band without passive-only words", () => {
  const res = evaluateVocabProfile({
    masteredWords: ["ubiquitous", "paradigms"],
    learningWords: ["ephemeral"],
    encounteredWords: ["architecture", "algorithm"],
    totalWordsRead: 2000,
  });

  assert.equal(res.available, true);
  const greBand = res.bands.find((b) => b.id === "gre");
  assert.ok(greBand);
  assert.ok(greBand.vocabWords.includes("ubiquitous"));
  assert.ok(greBand.vocabWords.includes("ephemeral"));
  // Passive-only encountered words should not leak into VocabView band filter list
  for (const band of res.bands) {
    assert.ok(!band.vocabWords.includes("architecture"));
    assert.ok(!band.vocabWords.includes("algorithm"));
  }
  // Inflected input form should also be preserved alongside its resolved lemma for exact matching
  const matchedParadigmBands = res.bands.filter(
    (b) => b.vocabWords.includes("paradigm") || b.vocabWords.includes("paradigms")
  );
  assert.ok(matchedParadigmBands.length > 0);
  assert.ok(matchedParadigmBands.every((b) => b.vocabWords.includes("paradigms")));
});
