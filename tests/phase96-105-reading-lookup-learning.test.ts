import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  computeReadingRhythmSnapshot,
  computeVocabRetentionHint,
  countHardParagraphBreakdown,
  isExpressionUsedInText,
} from "../src/lib/learner-flow";
import {
  computeDailyStudyPulse,
  estimateRemainingMinutes,
} from "../src/lib/reader-stats";
import {
  clearDictionaryCache,
  fetchOxfordEditionCached,
  getDictionaryCacheStats,
  peekOxfordEditionCache,
  primeOxfordEditionCache,
} from "../src/lib/dict-client-cache";
import {
  cleanShortChineseGloss,
  detectArticleDomain,
  resolveContextualGloss,
  resolveContextualGlossWithMeta,
} from "../src/lib/contextual-gloss";
import {
  computeLeechCards,
  computeReviewSessionForecast,
  isLeechVocabCard,
} from "../src/lib/srs";
import type { KnowledgeState, VocabCard } from "../src/lib/types";
import type { OxfordEntry } from "../src/lib/hkoup";

const sampleVocab = (overrides: Partial<VocabCard> = {}): VocabCard => ({
  id: overrides.id ?? "v1",
  word: overrides.word ?? "resilient",
  lemma: overrides.lemma ?? "resilient",
  meaning: overrides.meaning ?? "有韧性的",
  bookmarked: overrides.bookmarked ?? false,
  status: overrides.status ?? "learning",
  srsStage: overrides.srsStage ?? 1,
  nextReviewAt: overrides.nextReviewAt ?? new Date(Date.now() - 3600_000).toISOString(),
  reviewCount: overrides.reviewCount ?? 4,
  createdAt: overrides.createdAt ?? new Date().toISOString(),
  ...overrides,
});

test("Phase 96: isExpressionUsedInText matches y->ies/ied, consonant doubling, and exact phrases", () => {
  assert.equal(isExpressionUsedInText("The team relies on strict benchmarks.", "rely"), true);
  assert.equal(isExpressionUsedInText("We applied the patch yesterday.", "apply"), true);
  assert.equal(isExpressionUsedInText("The daemon stopped responding.", "stop"), true);
  assert.equal(isExpressionUsedInText("The daemon is stopping gracefully.", "stop"), true);
  assert.equal(isExpressionUsedInText("We need to figure out the root cause quickly.", "figure out"), true);
  assert.equal(isExpressionUsedInText("Nothing related appears here.", "figure out"), false);
});

test("Phase 96: countHardParagraphBreakdown, computeReadingRhythmSnapshot, and computeVocabRetentionHint", () => {
  const longPara = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
  const breakdown = countHardParagraphBreakdown({
    paragraphs: [
      "Short intro.",
      "This paragraph has enough characters to evaluate advanced vocabulary density cleanly.",
      longPara,
    ],
    pageStart: 0,
    pageEnd: 3,
    dictAdvanced: {
      "1": [
        { word: "ubiquitous", lemma: "ubiquitous", start: 0, end: 10, shortMeaning: "无处不在的" },
        { word: "salient", lemma: "salient", start: 12, end: 19, shortMeaning: "显著的" },
      ],
    },
    masteredWordSet: new Set<string>(),
  });
  assert.equal(breakdown.totalHard, 2);
  assert.equal(breakdown.byAdvancedWords, 1);
  assert.equal(breakdown.byLongSentence, 1);

  const rhythm = computeReadingRhythmSnapshot({
    paragraphs: [
      "One two three four five six seven eight nine ten.",
      "Eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty.",
    ],
    currentParagraphIndex: 1,
    masteredWordSet: new Set(["salient"]),
    dictAdvanced: {
      "0": [{ word: "salient", lemma: "salient", start: 0, end: 7, shortMeaning: "显著的" }],
      "1": [{ word: "tenuous", lemma: "tenuous", start: 0, end: 7, shortMeaning: "薄弱的" }],
    },
    wpm: 160,
  });
  assert.equal(rhythm.totalWords, 20);
  assert.equal(rhythm.remainingWords, 10);
  assert.equal(rhythm.currentProgressPct, 50);
  assert.equal(rhythm.masteredRatioPct, 50);

  const hint = computeVocabRetentionHint([
    sampleVocab({ id: "leech-1", reviewCount: 4, srsStage: 1, status: "learning" }),
    sampleVocab({ id: "mastered-1", reviewCount: 5, srsStage: 5, status: "mastered" }),
  ]);
  assert.equal(hint.leechCount, 1);
  assert.deepEqual(hint.leechIds, ["leech-1"]);
  assert.equal(hint.masteredRatioPct, 50);
});

test("Phase 96: computeDailyStudyPulse and estimateRemainingMinutes", () => {
  const now = new Date("2026-12-28T12:00:00Z");
  const todayIso = "2026-12-28T09:30:00Z";
  const yesterdayIso = "2026-12-27T09:30:00Z";
  const state: KnowledgeState = {
    documents: [
      {
        id: "d1",
        title: "AI Architecture",
        kind: "article",
        status: "reading",
        bookmarked: false,
        tags: [],
        paragraphs: ["hello world"],
        createdAt: yesterdayIso,
        updatedAt: todayIso,
      },
    ],
    highlights: [
      {
        id: "h1",
        documentId: "d1",
        type: "sentence",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 5,
        selectedText: "hello",
        contextSentence: "hello world",
        createdAt: todayIso,
      },
    ],
    vocabCards: [
      sampleVocab({
        id: "v-due-leech",
        reviewCount: 4,
        srsStage: 1,
        status: "learning",
        nextReviewAt: yesterdayIso,
      }),
    ],
    concepts: [],
    lookupHistory: [
      {
        id: "l1",
        mode: "word",
        documentId: "d1",
        selectedText: "kv cache",
        translation: "键值缓存",
        contextSentence: "kv cache speeds up decoding",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 8,
        createdAt: todayIso,
      },
    ],
    cornellNotes: [],
    chatsByDoc: {},
    readingProgress: {},
    customSkills: [],
    settings: {} as KnowledgeState["settings"],
  };

  const pulse = computeDailyStudyPulse(state, now);
  assert.equal(pulse.todayLookups, 1);
  assert.equal(pulse.todayHighlights, 1);
  assert.equal(pulse.todayReadDocs, 1);
  assert.equal(pulse.dueReviews, 1);
  assert.equal(pulse.leechCount, 1);

  assert.equal(estimateRemainingMinutes(800, 50, 160), 3);
  assert.equal(estimateRemainingMinutes(800, 100, 160), 0);
});

test("Phase 98: Oxford edition cache priming, stats, and fetchOxfordEditionCached deduplication", async () => {
  clearDictionaryCache();
  const sampleEntry: OxfordEntry = {
    word: "transformer",
    edition: "oald",
    editions: ["oald", "ode"],
    audio: [],
    senses: [{ label: "n.", zh: "变换器", en: "a model architecture", examples: [] }],
    images: [],
    more: false,
  };
  primeOxfordEditionCache("transformer", "oald", sampleEntry);
  assert.equal(peekOxfordEditionCache("Transformer", "OALD")?.edition, "oald");
  assert.equal(getDictionaryCacheStats().editions, 1);

  let fetchCount = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCount += 1;
    return new Response(
      JSON.stringify({ ...sampleEntry, edition: "ode" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const [a, b] = await Promise.all([
      fetchOxfordEditionCached("transformer", "ode"),
      fetchOxfordEditionCached("transformer", "ode"),
    ]);
    assert.equal(fetchCount, 1);
    assert.equal(a?.edition, "ode");
    assert.equal(b?.edition, "ode");
  } finally {
    globalThis.fetch = originalFetch;
    clearDictionaryCache();
  }
});

test("Phase 99: expanded tech/business/academic contextual glosses and cleanShortChineseGloss", () => {
  assert.equal(
    detectArticleDomain(["Transformer attention and KV cache reduce inference latency for LLM agents."]),
    "tech"
  );
  assert.equal(
    detectArticleDomain(["Quarterly guidance raised ARR and EBITDA while lowering CAC and capex."]),
    "business"
  );
  assert.equal(
    detectArticleDomain(["Empirical studies corroborate this caveat despite spurious correlations."]),
    "academic"
  );

  const techRes = resolveContextualGlossWithMeta("attention", "注意力", "tech");
  assert.equal(techRes.overridden, true);
  assert.match(techRes.gloss, /注意力机制/);

  assert.match(resolveContextualGloss("guidance", "指导", "business"), /业绩指引/);
  assert.match(resolveContextualGloss("caveat", "警告", "academic"), /前提条件|说明/);
  assert.equal(cleanShortChineseGloss("1.　重要前提；补充说明"), "重要前提");
});

test("Phase 102: SRS leech detection and review session forecast", () => {
  const nowMs = Date.parse("2026-12-28T12:00:00Z");
  const cards = [
    sampleVocab({
      id: "overdue-leech",
      reviewCount: 4,
      srsStage: 1,
      status: "learning",
      nextReviewAt: "2026-12-26T10:00:00Z",
    }),
    sampleVocab({
      id: "due-today",
      reviewCount: 1,
      srsStage: 1,
      status: "learning",
      nextReviewAt: "2026-12-28T10:00:00Z",
    }),
    sampleVocab({
      id: "tomorrow",
      reviewCount: 2,
      srsStage: 2,
      status: "learning",
      nextReviewAt: "2026-12-29T06:00:00Z",
    }),
    sampleVocab({
      id: "week",
      reviewCount: 3,
      srsStage: 3,
      status: "learning",
      nextReviewAt: "2027-01-02T06:00:00Z",
    }),
  ];

  assert.equal(isLeechVocabCard(cards[0]), true);
  assert.equal(isLeechVocabCard(cards[1]), false);
  assert.deepEqual(
    computeLeechCards(cards).map((c) => c.id),
    ["overdue-leech"]
  );

  const forecast = computeReviewSessionForecast(cards, nowMs);
  assert.equal(forecast.overdue, 1);
  assert.equal(forecast.dueToday, 2);
  assert.equal(forecast.tomorrow, 1);
  assert.equal(forecast.next7Days, 2);
  assert.equal(forecast.leechCount, 1);
});

test("Phase 105: Apple monochrome & zero-dark-media hygiene across all Phase 96-104 touched components", () => {
  const files = [
    "src/components/ReaderPopover.tsx",
    "src/components/OxfordEntryPanel.tsx",
    "src/components/ReaderSpeech.tsx",
    "src/components/GuideAnnotationBlock.tsx",
    "src/components/ReviewView.tsx",
    "src/components/VocabView.tsx",
    "src/components/SentencesView.tsx",
    "src/components/HomeDashboardView.tsx",
  ];
  const forbidden =
    /\b(?:dark:|bg-red-|text-red-|bg-rose-|text-rose-|border-rose-|bg-amber-|text-amber-|border-amber-|bg-emerald-|text-emerald-|border-emerald-)/;

  for (const rel of files) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    const match = content.match(forbidden);
    assert.equal(
      match,
      null,
      `Found forbidden Tailwind class "${match?.[0]}" in ${rel}`
    );
  }
});
