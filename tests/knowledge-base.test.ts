import test from "node:test";
import assert from "node:assert/strict";
import { mergeUnflushedOutbox } from "../src/lib/outbox-merge";
import {
  buildTombstoneIndex,
  createEmptyPendingDeletions,
  filterRowsByTombstones,
  parsePendingDeletionRecord,
  removeSentDeletions,
  serializePendingDeletionSets,
  snapshotDeletionPayload,
} from "../src/lib/sync-tombstones";
import { estimateReadingMetrics, extractVocabProfileInput } from "../src/lib/reader-stats";
import { buildViewportAwareDocContext, selectParagraphsForGuide } from "../src/lib/ai-context";
import {
  buildAskNotePayload,
  buildLibraryAskContext,
  extractSearchTokens,
  searchKnowledgeBase,
} from "../src/lib/global-search";
import { parsePageRanges, splitPdfPagesIntoChapters } from "../src/lib/pdf-parser";
import {
  getPdfTotalPages,
  paragraphForPdfPage,
  searchDocumentParagraphs,
} from "../src/lib/pdf-position";
import {
  buildObsidianFilename,
  buildObsidianVaultFiles,
  exportArticleToObsidianMarkdown,
  exportArticleToPrintableHtml,
  exportConceptsToMarkdown,
  exportCornellNoteToMarkdown,
  exportObsidianVaultZip,
  exportSentencesToMarkdown,
  exportSingleSentenceCardMarkdown,
  exportVocabToAnkiTsv,
  exportWeeklyDigestMarkdown,
  parseBackupJson,
} from "../src/lib/knowledge-export";
import {
  buildClozeSentence,
  buildDocVocabIndex,
  checkClozeAnswer,
  findFrequentUnsavedLookups,
  findLearningVocabInDoc,
  findRelatedDocuments,
  findVocabInSentence,
  pickDailyResurfaceItems,
} from "../src/lib/knowledge-links";
import type { KnowledgeState } from "../src/lib/types";

function makeBaseState(overrides: Partial<KnowledgeState> = {}): KnowledgeState {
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
    ...overrides,
  };
}

test("mergeUnflushedOutbox recovers vocab, highlights, notes, concepts, chats and newer progress for existing server docs while respecting tombstones", () => {
  const serverDoc = {
    id: "doc-1",
    title: "Existing Server Article",
    kind: "article" as const,
    status: "reading" as const,
    bookmarked: false,
    tags: [],
    paragraphs: ["Hello resilient world."],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
  const base = makeBaseState({
    documents: [serverDoc],
    readingProgress: {
      "doc-1": {
        documentId: "doc-1",
        lastParagraphIndex: 1,
        maxParagraphIndex: 1,
        progressPercent: 10,
        totalReadingSeconds: 60,
        lastReadAt: "2026-01-02T00:00:00Z",
        openCount: 1,
      },
    },
  });

  const outbox = makeBaseState({
    documents: [serverDoc],
    vocabCards: [
      {
        id: "vc-new",
        word: "resilient",
        lemma: "resilient",
        meaning: "有韧性的",
        bookmarked: false,
        status: "new",
        srsStage: 0,
        nextReviewAt: "2026-01-03T00:00:00Z",
        reviewCount: 0,
        createdAt: "2026-01-03T00:00:00Z",
      },
      {
        id: "vc-deleted",
        word: "obsolete",
        lemma: "obsolete",
        meaning: "过时的",
        bookmarked: false,
        status: "new",
        srsStage: 0,
        nextReviewAt: "2026-01-03T00:00:00Z",
        reviewCount: 0,
        createdAt: "2026-01-03T00:00:00Z",
      },
    ],
    highlights: [
      {
        id: "hl-new",
        documentId: "doc-1",
        type: "sentence",
        selectedText: "Hello resilient world.",
        contextSentence: "Hello resilient world.",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 22,
        userNote: "great sentence",
        createdAt: "2026-01-03T00:00:00Z",
      },
      {
        id: "hl-deleted",
        documentId: "doc-1",
        type: "sentence",
        selectedText: "skip me",
        contextSentence: "skip me",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 7,
        createdAt: "2026-01-03T00:00:00Z",
      },
    ],
    concepts: [
      {
        id: "c-new",
        documentId: "doc-1",
        title: "Antifragility",
        summary: "Gains from disorder",
        relatedWords: ["resilient"],
        createdAt: "2026-01-03T00:00:00Z",
      },
    ],
    cornellNotes: [
      {
        id: "cn-1",
        documentId: "doc-1",
        cues: [{ question: "Why?", answer: "Because." }],
        summary: "Core summary",
        retelling: "My retelling",
        updatedAt: "2026-01-03T00:00:00Z",
      },
    ],
    chatsByDoc: {
      "doc-1": [
        { id: "m-1", role: "user", content: "Explain this", createdAt: "2026-01-03T00:00:00Z" },
      ],
    },
    readingProgress: {
      "doc-1": {
        documentId: "doc-1",
        lastParagraphIndex: 5,
        maxParagraphIndex: 5,
        progressPercent: 55,
        totalReadingSeconds: 180,
        lastReadAt: "2026-01-03T00:00:00Z",
        openCount: 2,
      },
    },
  });

  const merged = mergeUnflushedOutbox(base, outbox, {
    vocabIds: ["vc-deleted"],
    highlightIds: ["hl-deleted"],
  });

  assert.equal(merged.vocabCards.length, 1);
  assert.equal(merged.vocabCards[0].id, "vc-new");
  assert.equal(merged.highlights.length, 1);
  assert.equal(merged.highlights[0].id, "hl-new");
  assert.equal(merged.concepts.length, 1);
  assert.equal(merged.cornellNotes.length, 1);
  assert.equal(merged.chatsByDoc["doc-1"]?.length, 1);
  assert.equal(merged.readingProgress["doc-1"]?.progressPercent, 55);
});

test("sync-tombstones persists and clears customSkillIds and clearedChatDocIds", () => {
  const sets = createEmptyPendingDeletions();
  sets.customSkillIds.add("sk-1");
  sets.clearedChatDocIds.add("doc-chat-1");

  const serialized = serializePendingDeletionSets(sets);
  assert.ok(serialized);
  const parsed = parsePendingDeletionRecord(serialized);
  assert.ok(parsed);
  assert.equal(parsed.customSkillIds.has("sk-1"), true);
  assert.equal(parsed.clearedChatDocIds.has("doc-chat-1"), true);

  const snap = snapshotDeletionPayload(parsed);
  assert.deepEqual(snap.customSkillIds, ["sk-1"]);
  assert.deepEqual(snap.clearedChatDocIds, ["doc-chat-1"]);

  removeSentDeletions(parsed, snap);
  assert.equal(parsed.customSkillIds.size, 0);
  assert.equal(parsed.clearedChatDocIds.size, 0);

  const tombMap = buildTombstoneIndex([
    { entity_type: "custom_skill", entity_id: "sk-1", deleted_at: "2026-01-01T00:00:00Z" },
  ]);
  const filtered = filterRowsByTombstones(
    [{ id: "sk-1" }, { id: "sk-2" }],
    "custom_skill",
    tombMap
  );
  assert.deepEqual(filtered, [{ id: "sk-2" }]);
});

test("reader-stats aligns mastered count with srsStage >= 5 and includes bodyDeferred books", () => {
  const state = makeBaseState({
    documents: [
      {
        id: "doc-book-1",
        title: "Long Cloud Book",
        kind: "article",
        status: "reading",
        bookmarked: false,
        tags: [],
        paragraphs: [],
        bodyDeferred: true,
        meta: { wordCount: 10000, paragraphCount: 200 },
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ],
    readingProgress: {
      "doc-book-1": {
        documentId: "doc-book-1",
        lastParagraphIndex: 100,
        maxParagraphIndex: 100,
        progressPercent: 50,
        totalReadingSeconds: 1200,
        lastReadAt: "2026-01-02T00:00:00Z",
        openCount: 3,
      },
    },
    vocabCards: [
      {
        id: "v-1",
        word: "ephemeral",
        lemma: "ephemeral",
        meaning: "短暂的",
        bookmarked: false,
        status: "learning",
        srsStage: 5,
        nextReviewAt: "2026-02-01T00:00:00Z",
        reviewCount: 6,
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    highlights: [
      {
        id: "h-1",
        documentId: "doc-book-1",
        type: "sentence",
        selectedText: "Serendipity favors the prepared mind.",
        contextSentence: "Serendipity favors the prepared mind.",
        paragraphIndex: 10,
        startOffset: 0,
        endOffset: 37,
        createdAt: "2026-01-02T00:00:00Z",
      },
    ],
  });

  const profileInput = extractVocabProfileInput(state);
  assert.equal(profileInput.masteredWords.includes("ephemeral"), true);
  assert.equal(profileInput.totalWordsRead, 5000);
  assert.equal(profileInput.encounteredWords.includes("serendipity"), true);
});

test("ai-context builds viewport-aware window and selects untranslated guide slices", () => {
  const paragraphs = Array.from({ length: 40 }, (_, i) =>
    i === 0
      ? "# Chapter 1"
      : i === 20
      ? "## Chapter 2"
      : i === 22
      ? "[图片]\nhttps://example.com/a.png\ndiagram"
      : `Paragraph ${i} discusses knowledge compounding and deep reading.`
  );

  const ctx = buildViewportAwareDocContext({
    doc: {
      id: "d1",
      title: "Deep Reading",
      kind: "article",
      status: "reading",
      bookmarked: false,
      tags: [],
      paragraphs,
      meta: {
        chapters: [
          { title: "Chapter 1", paragraphIndex: 0 },
          { title: "Chapter 2", paragraphIndex: 20 },
        ],
      },
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    },
    focusParagraphIndex: 21,
    highlights: [
      {
        id: "hl-1",
        documentId: "d1",
        type: "sentence",
        selectedText: "knowledge compounding",
        contextSentence: "Paragraph 21 discusses knowledge compounding.",
        paragraphIndex: 21,
        startOffset: 0,
        endOffset: 21,
        userNote: "Key insight",
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    maxChars: 1200,
  });

  assert.ok(ctx.includes("Chapter 1"));
  assert.ok(ctx.includes("[22] Paragraph 21"));
  assert.ok(ctx.includes("Key insight"));
  assert.ok(ctx.length <= 1200);

  const slices = selectParagraphsForGuide({
    paragraphs,
    existingTranslations: { "21": "已翻译" },
    startIndex: 20,
    limit: 3,
  });
  assert.deepEqual(
    slices.map((s) => s.index),
    [20, 23, 24]
  );
});

test("global-search matches across all 6 entity types", () => {
  const state = makeBaseState({
    documents: [
      {
        id: "doc-1",
        title: "Compounding Knowledge",
        kind: "article",
        status: "reading",
        bookmarked: false,
        tags: ["thinking"],
        paragraphs: ["Compounding works best with deliberate reading."],
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ],
    vocabCards: [
      {
        id: "v-1",
        word: "compounding",
        lemma: "compound",
        meaning: "复利增长",
        bookmarked: false,
        status: "learning",
        srsStage: 2,
        nextReviewAt: "2026-01-05T00:00:00Z",
        reviewCount: 2,
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    highlights: [
      {
        id: "h-1",
        documentId: "doc-1",
        type: "sentence",
        selectedText: "Compounding works best with deliberate reading.",
        contextSentence: "Compounding works best with deliberate reading.",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 47,
        userNote: "复利笔记",
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    concepts: [
      {
        id: "c-1",
        documentId: "doc-1",
        title: "Knowledge Compounding",
        summary: "Ideas connect over time.",
        relatedWords: ["compound"],
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    cornellNotes: [
      {
        id: "cn-1",
        documentId: "doc-1",
        cues: [{ question: "What drives compounding?", answer: "Consistency" }],
        summary: "Compounding summary",
        retelling: "",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ],
    chatsByDoc: {
      "doc-1": [
        {
          id: "m-1",
          role: "assistant",
          content: "Compounding in reading means linking old and new mental models.",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    },
  });

  const hits = searchKnowledgeBase(state, "compounding");
  const types = new Set(hits.map((h) => h.type));
  assert.deepEqual(
    types,
    new Set(["document", "vocab", "sentence", "concept", "cornell", "chat"])
  );
});

test("knowledge-export generates Obsidian Markdown, Anki TSV, and parses JSON backups safely", () => {
  const doc = {
    id: "doc-1",
    title: "How to Read: A Guide",
    author: "Jane Doe",
    kind: "article" as const,
    status: "done" as const,
    bookmarked: true,
    tags: ["reading", "craft"],
    summary: "Read actively and connect ideas.",
    paragraphs: ["Active reading builds lasting memory."],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
  const highlights = [
    {
      id: "h-w",
      documentId: "doc-1",
      type: "word" as const,
      selectedText: "lasting",
      lemma: "lasting",
      contextSentence: "Active reading builds lasting memory.",
      paragraphIndex: 0,
      startOffset: 22,
      endOffset: 29,
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "h-s",
      documentId: "doc-1",
      type: "sentence" as const,
      selectedText: "Active reading builds lasting memory.",
      contextSentence: "Active reading builds lasting memory.",
      paragraphIndex: 0,
      startOffset: 0,
      endOffset: 37,
      userNote: "Core thesis",
      translation: "主动阅读建立持久记忆。",
      createdAt: "2026-01-01T00:00:00Z",
    },
  ];
  const vocabCards = [
    {
      id: "v-1",
      word: "lasting",
      lemma: "lasting",
      phonetic: "ˈlɑːstɪŋ",
      pos: "adj.",
      meaning: "持久的",
      personalNote: "高频写作词",
      bookmarked: false,
      status: "learning" as const,
      srsStage: 2,
      nextReviewAt: "2026-01-05T00:00:00Z",
      reviewCount: 2,
      createdAt: "2026-01-01T00:00:00Z",
    },
  ];

  assert.equal(buildObsidianFilename(doc.title), "How to Read A Guide.md");

  const md = exportArticleToObsidianMarkdown({
    doc,
    highlights,
    vocabCards,
    exportedAt: "2026-12-27T00:00:00Z",
  });
  assert.ok(md.startsWith("---\n"));
  assert.ok(md.includes('title: "How to Read: A Guide"'));
  assert.ok(md.includes("[[lasting]]"));
  assert.ok(md.includes("Core thesis"));

  const tsv = exportVocabToAnkiTsv(vocabCards, highlights);
  assert.ok(tsv.includes("#separator:tab"));
  assert.ok(tsv.includes("lasting\t/ˈlɑːstɪŋ/\tadj.\t持久的\t高频写作词\tActive reading builds lasting memory.\tlexitrace word learning"));

  const okBackup = parseBackupJson(JSON.stringify({ documents: [doc], vocabCards, highlights }));
  assert.equal(okBackup.ok, true);
  if (okBackup.ok) {
    assert.equal(okBackup.counts.documents, 1);
    assert.equal(okBackup.counts.vocabCards, 1);
  }

  const badBackup = parseBackupJson("{invalid");
  assert.equal(badBackup.ok, false);
});

test("buildClozeSentence masks target word, inflections, and supports first-letter hints", () => {
  const exact = buildClozeSentence(
    "The committee ratified the agreement yesterday.",
    "ratify",
    "ratify",
    false
  );
  assert.equal(exact.matched, true);
  assert.equal(exact.answer, "ratified");
  assert.equal(exact.masked, "The committee ____ the agreement yesterday.");

  const hinted = buildClozeSentence(
    "Deep work compounds over time.",
    "compound",
    "compound",
    true
  );
  assert.equal(hinted.matched, true);
  assert.equal(hinted.masked, "Deep work c____ over time.");

  const missing = buildClozeSentence("Nothing matches here.", "ephemeral", "ephemeral", false);
  assert.equal(missing.matched, false);
});

test("findRelatedDocuments ranks cross-document links by shared vocab, concepts, tags, and category", () => {
  const d1 = {
    id: "doc-1",
    kind: "article" as const,
    title: "AI Agents in Production",
    paragraphs: ["Agents use memory."],
    tags: ["ai", "systems"],
    status: "reading" as const,
    bookmarked: false,
    createdAt: "2026-12-20T00:00:00Z",
    updatedAt: "2026-12-20T00:00:00Z",
  };
  const d2 = {
    id: "doc-2",
    kind: "article" as const,
    title: "Memory Systems for LLMs",
    paragraphs: ["Compounding memory."],
    tags: ["ai"],
    status: "reading" as const,
    bookmarked: false,
    createdAt: "2026-12-21T00:00:00Z",
    updatedAt: "2026-12-21T00:00:00Z",
  };
  const d3 = {
    id: "doc-3",
    kind: "article" as const,
    title: "Cooking Pasta",
    paragraphs: ["Boil water."],
    tags: ["food"],
    status: "reading" as const,
    bookmarked: false,
    createdAt: "2026-12-22T00:00:00Z",
    updatedAt: "2026-12-22T00:00:00Z",
  };
  const highlights = [
    {
      id: "h-1",
      documentId: "doc-1",
      type: "word" as const,
      selectedText: "compounding",
      lemma: "compound",
      contextSentence: "Compounding memory matters.",
      paragraphIndex: 0,
      startOffset: 0,
      endOffset: 11,
      createdAt: "2026-12-20T00:00:00Z",
    },
    {
      id: "h-2",
      documentId: "doc-2",
      type: "word" as const,
      selectedText: "compounds",
      lemma: "compound",
      contextSentence: "Knowledge compounds fast.",
      paragraphIndex: 0,
      startOffset: 10,
      endOffset: 19,
      createdAt: "2026-12-21T00:00:00Z",
    },
  ];
  const matches = findRelatedDocuments({
    activeDoc: d1,
    documents: [d1, d2, d3],
    highlights,
    concepts: [],
    limit: 3,
  });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].doc.id, "doc-2");
  assert.deepEqual(matches[0].sharedWords, ["compound"]);
  assert.ok(matches[0].reason.includes("共现 1 个生词"));

  const idx = buildDocVocabIndex(highlights);
  assert.equal(idx.freq.get("compound"), 2);
  assert.equal(idx.byDoc.get("doc-1")?.has("compound"), true);
  assert.equal(idx.byDoc.get("doc-2")?.has("compound"), true);
});

test("pickDailyResurfaceItems is deterministic per date and mixes sentences and concepts", () => {
  const state = makeBaseState({
    documents: [
      {
        id: "doc-1",
        kind: "article",
        title: "Deep Reading",
        paragraphs: ["Reading builds thought."],
        tags: [],
        status: "reading",
        bookmarked: false,
        createdAt: "2026-12-20T00:00:00Z",
        updatedAt: "2026-12-20T00:00:00Z",
      },
    ],
    highlights: [
      {
        id: "s-1",
        documentId: "doc-1",
        type: "sentence",
        selectedText: "Reading builds thought.",
        contextSentence: "Reading builds thought.",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 23,
        userNote: "Key insight",
        createdAt: "2026-12-20T00:00:00Z",
      },
    ],
    concepts: [
      {
        id: "c-1",
        documentId: "doc-1",
        title: "Spaced Repetition",
        englishTerm: "SRS",
        summary: "Review right before forgetting.",
        relatedWords: ["recall"],
        createdAt: "2026-12-20T00:00:00Z",
      },
    ],
  });
  const first = pickDailyResurfaceItems(state, "2026-12-27", 0, 3);
  const again = pickDailyResurfaceItems(state, "2026-12-27", 0, 3);
  assert.equal(first.length, 2);
  assert.deepEqual(
    first.map((i) => i.id),
    again.map((i) => i.id)
  );
  assert.ok(first.some((i) => i.kind === "sentence"));
  assert.ok(first.some((i) => i.kind === "concept"));
});

test("exportSentencesToMarkdown and exportWeeklyDigestMarkdown produce Obsidian-ready Markdown", () => {
  const state = makeBaseState({
    documents: [
      {
        id: "doc-1",
        kind: "article",
        title: "Compounding Knowledge",
        paragraphs: ["Great ideas compound when revisited."],
        tags: ["learning"],
        status: "done",
        bookmarked: false,
        createdAt: "2026-12-25T00:00:00Z",
        updatedAt: "2026-12-26T00:00:00Z",
      },
    ],
    highlights: [
      {
        id: "s-1",
        documentId: "doc-1",
        type: "sentence",
        selectedText: "Great ideas compound when revisited.",
        contextSentence: "Great ideas compound when revisited.",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 36,
        translation: "好想法在重温时会产生复利。",
        userNote: "精读核心原则",
        createdAt: "2026-12-26T00:00:00Z",
      },
    ],
    vocabCards: [
      {
        id: "v-1",
        word: "compound",
        lemma: "compound",
        phonetic: "kəmˈpaʊnd",
        meaning: "使复利增长；加剧",
        bookmarked: false,
        status: "learning",
        srsStage: 1,
        nextReviewAt: "2026-12-28T00:00:00Z",
        reviewCount: 1,
        createdAt: "2026-12-26T00:00:00Z",
      },
    ],
    cornellNotes: [
      {
        id: "n-1",
        documentId: "doc-1",
        cues: [],
        summary: "重温带来复利",
        retelling: "Ideas grow nonlinearly when actively recalled.",
        updatedAt: "2026-12-26T12:00:00Z",
      },
    ],
    readingProgress: {
      "doc-1": {
        documentId: "doc-1",
        lastParagraphIndex: 0,
        maxParagraphIndex: 0,
        progressPercent: 100,
        openCount: 1,
        lastReadAt: "2026-12-26T12:00:00Z",
        totalReadingSeconds: 600,
      },
    },
  });

  const sentencesMd = exportSentencesToMarkdown(
    state.highlights,
    state.documents,
    "2026-12-27"
  );
  assert.ok(sentencesMd.startsWith("---\n"));
  assert.ok(sentencesMd.includes("## [[Compounding Knowledge]]"));
  assert.ok(sentencesMd.includes("> Great ideas compound when revisited."));
  assert.ok(sentencesMd.includes("精读核心原则"));

  const digestMd = exportWeeklyDigestMarkdown({
    state,
    days: 7,
    now: new Date("2026-12-27T12:00:00Z"),
  });
  assert.ok(digestMd.startsWith("---\n"));
  assert.ok(digestMd.includes("new_vocab: 1"));
  assert.ok(digestMd.includes("[[Compounding Knowledge]]"));
  assert.ok(digestMd.includes("**[[compound]]**"));
  assert.ok(digestMd.includes("Ideas grow nonlinearly"));

  const cardMd = exportSingleSentenceCardMarkdown(
    state.highlights[0],
    state.documents[0],
    "2026-12-27"
  );
  assert.ok(cardMd.startsWith("---\n"));
  assert.ok(cardMd.includes("type: sentence-card"));
  assert.ok(cardMd.includes('source: "[[Compounding Knowledge]]"'));
  assert.ok(cardMd.includes("> Great ideas compound when revisited."));
  assert.ok(cardMd.includes("### 我的批注"));

  const conceptsMd = exportConceptsToMarkdown(
    [
      {
        id: "c-1",
        documentId: "doc-1",
        title: "复利记忆",
        englishTerm: "Compounding Memory",
        summary: "主动回忆让知识非线性增长。",
        relatedWords: ["compound"],
        createdAt: "2026-12-26T00:00:00Z",
      },
    ],
    state.documents,
    "2026-12-27"
  );
  assert.ok(conceptsMd.includes("## 复利记忆（Compounding Memory）"));
  assert.ok(conceptsMd.includes("[[Compounding Knowledge]]"));
  assert.ok(conceptsMd.includes("[[compound]]"));

  const cornellMd = exportCornellNoteToMarkdown(
    {
      cues: [{ question: "Why revisit ideas?", answer: "Because recall compounds." }],
      summary: "重温带来复利",
      retelling: "Ideas grow nonlinearly when actively recalled.",
      updatedAt: "2026-12-26T12:00:00Z",
    },
    state.documents[0],
    "2026-12-27"
  );
  assert.ok(cornellMd.includes("# [[Compounding Knowledge]] — 康奈尔精读笔记"));
  assert.ok(cornellMd.includes("**Q**: Why revisit ideas?"));
  assert.ok(cornellMd.includes("Ideas grow nonlinearly"));
});

test("findVocabInSentence links inflected words and phrases without substring false positives", () => {
  const vocabCards = [
    {
      id: "v-1",
      word: "compound",
      lemma: "compound",
      meaning: "复利增长",
      bookmarked: false,
      status: "learning" as const,
      srsStage: 1,
      nextReviewAt: "2026-12-28T00:00:00Z",
      reviewCount: 1,
      createdAt: "2026-12-26T00:00:00Z",
    },
    {
      id: "v-2",
      word: "in the long run",
      lemma: "in the long run",
      meaning: "从长远来看",
      bookmarked: false,
      status: "new" as const,
      srsStage: 0,
      nextReviewAt: "2026-12-28T00:00:00Z",
      reviewCount: 0,
      createdAt: "2026-12-26T00:00:00Z",
    },
    {
      id: "v-3",
      word: "art",
      lemma: "art",
      meaning: "艺术",
      bookmarked: false,
      status: "new" as const,
      srsStage: 0,
      nextReviewAt: "2026-12-28T00:00:00Z",
      reviewCount: 0,
      createdAt: "2026-12-26T00:00:00Z",
    },
  ];

  const hits = findVocabInSentence(
    "Smart reading compounds knowledge in the long run.",
    vocabCards
  );
  assert.deepEqual(
    hits.map((v) => v.lemma),
    ["compound", "in the long run"]
  );
});

test("findLearningVocabInDoc matches active learning vocab, skips mastered words and bodyDeferred docs", () => {
  const vocabCards = [
    {
      id: "v-1",
      word: "resilient",
      lemma: "resilient",
      meaning: "有韧性的",
      bookmarked: false,
      status: "learning" as const,
      srsStage: 2,
      nextReviewAt: "2026-12-28T00:00:00Z",
      reviewCount: 2,
      createdAt: "2026-12-26T00:00:00Z",
    },
    {
      id: "v-2",
      word: "masteredword",
      lemma: "masteredword",
      meaning: "已掌握",
      bookmarked: false,
      status: "mastered" as const,
      srsStage: 5,
      nextReviewAt: "2027-01-28T00:00:00Z",
      reviewCount: 6,
      createdAt: "2026-12-26T00:00:00Z",
    },
    {
      id: "v-3",
      word: "leverage",
      lemma: "leverage",
      meaning: "利用",
      bookmarked: false,
      status: "new" as const,
      srsStage: 0,
      nextReviewAt: "2026-12-28T00:00:00Z",
      reviewCount: 0,
      createdAt: "2026-12-26T00:00:00Z",
    },
  ];

  const match = findLearningVocabInDoc(
    {
      paragraphs: [
        "[图片]\nhttps://example.com/x.png\nresilient",
        "Teams leveraging resilient systems outperform masteredword benchmarks.",
      ],
    },
    vocabCards
  );
  assert.equal(match.total, 2);
  assert.deepEqual(match.words, ["resilient", "leverage"]);

  const deferred = findLearningVocabInDoc(
    { paragraphs: [], bodyDeferred: true },
    vocabCards
  );
  assert.equal(deferred.total, 0);
  assert.deepEqual(deferred.words, []);
});

test("extractSearchTokens, multi-word searchKnowledgeBase, and buildLibraryAskContext support Ask-Your-Library safely", () => {
  const tokens = extractSearchTokens("帮我总结一下 attention 和 memory 的观点");
  assert.ok(tokens.includes("attention"));
  assert.ok(tokens.includes("memory"));

  const state = makeBaseState({
    documents: [
      {
        id: "doc-1",
        title: "Attention Is All You Need",
        kind: "article",
        status: "done",
        bookmarked: false,
        tags: ["ai", "transformer"],
        summary: "Self-attention replaces recurrence for sequence modeling.",
        paragraphs: ["Attention mechanisms allow direct long-range memory access."],
        createdAt: "2026-12-20T00:00:00Z",
        updatedAt: "2026-12-26T00:00:00Z",
      },
      {
        id: "doc-book-2",
        title: "Deferred Cloud Book",
        kind: "article",
        status: "reading",
        bookmarked: false,
        tags: ["systems"],
        summary: "A deferred book summary about durable memory.",
        paragraphs: [],
        bodyDeferred: true,
        createdAt: "2026-12-21T00:00:00Z",
        updatedAt: "2026-12-27T00:00:00Z",
      },
    ],
    concepts: [
      {
        id: "c-1",
        documentId: "doc-1",
        title: "自注意力机制",
        englishTerm: "Self-Attention",
        summary: "并行计算词元间依赖关系。",
        relatedWords: ["attention"],
        createdAt: "2026-12-26T00:00:00Z",
      },
    ],
  });

  const multiHits = searchKnowledgeBase(state, "attention memory");
  assert.ok(multiHits.some((h) => h.docId === "doc-1"));
  assert.ok(multiHits.some((h) => h.docId === "doc-book-2"));
  assert.ok(multiHits.some((h) => h.type === "concept"));

  const ctx = buildLibraryAskContext(state, "总结 attention 和 memory 的联系");
  assert.ok(ctx.matchedByQuery >= 2);
  assert.ok(ctx.contextText.includes("[1]"));
  assert.ok(ctx.citations.length >= 2);

  const broad = buildLibraryAskContext(state, "帮我总结最近读过的核心主题");
  assert.ok(broad.citations.length >= 2);
  assert.ok(broad.contextText.includes("Deferred Cloud Book"));

  const note = buildAskNotePayload(
    "总结 attention 和 memory 的联系",
    "**核心结论**：自注意力机制让长距离记忆访问成为可能 [1]。\n\n结合持久内存可进一步复利 [2]。",
    ctx.citations
  );
  assert.ok(note.title.startsWith("问答笔记："));
  assert.ok(note.summary.includes("核心结论"));
  assert.ok(note.paragraphs.includes("## 提问"));
  assert.ok(note.paragraphs.includes("## AI 综合回答"));
  assert.ok(note.paragraphs.includes("## 引用来源"));
  assert.ok(note.paragraphs.some((p) => p.startsWith("- [1]")));
});

test("Stirling-inspired PDF page ranges, original PDF page jumping, and full-document search work accurately", () => {
  assert.equal(parsePageRanges("", 20), null);
  assert.deepEqual([...(parsePageRanges("2-4，7, 19-", 20) || [])].sort((a, b) => a - b), [2, 3, 4, 7, 19, 20]);
  assert.deepEqual([...(parsePageRanges("-3", 10) || [])].sort((a, b) => a - b), [1, 2, 3]);
  assert.equal(parsePageRanges("99-120", 10)?.size, 0);

  const chapters = splitPdfPagesIntoChapters({
    bookTitle: "Deep Systems",
    pageParagraphs: [
      ["Front matter copyright"],
      ["Chapter 1 body on page two."],
      ["Chapter 1 continued on page three."],
      ["Appendix references on page four."],
    ],
    mode: "single",
    pageRange: "2-3",
  });
  assert.equal(chapters.length, 1);
  assert.equal(chapters[0].startPage, 2);
  assert.equal(chapters[0].endPage, 3);
  assert.equal(chapters[0].paragraphs.length, 2);
  assert.ok(!chapters[0].paragraphs.some((p) => p.includes("copyright")));

  const pdfDoc = {
    id: "doc-book-pdf-test",
    title: "Systems Paper",
    kind: "article" as const,
    status: "reading" as const,
    bookmarked: false,
    tags: [],
    paragraphs: [
      "[图片]\nhttps://example.com/fig1.png\narchitecture",
      "Page 1 introduces distributed consensus.",
      "Page 5 explains Raft leader election.",
      "Page 12 covers log compaction and snapshots.",
    ],
    meta: { pdfPages: [1, 1, 5, 12] },
    createdAt: "2026-12-27T00:00:00Z",
    updatedAt: "2026-12-27T00:00:00Z",
  };

  assert.equal(getPdfTotalPages(pdfDoc), 12);
  assert.equal(paragraphForPdfPage(pdfDoc, 5), 2);
  assert.equal(paragraphForPdfPage(pdfDoc, 8), 3);
  assert.equal(paragraphForPdfPage(pdfDoc, 99), 3);

  const hits = searchDocumentParagraphs(pdfDoc, "raft");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].paragraphIndex, 2);
  assert.equal(hits[0].pdfPage, 5);
  assert.ok(hits[0].snippet.includes("Raft"));

  const imgHits = searchDocumentParagraphs(pdfDoc, "architecture");
  assert.equal(imgHits.length, 0);
});

test("Obsidian Vault ZIP export and active typing Cloze spelling checker work accurately", () => {
  const state = makeBaseState({
    documents: [
      {
        id: "doc-1",
        title: "Systems Thinking",
        author: "Donella Meadows",
        kind: "article",
        status: "done",
        bookmarked: true,
        tags: ["systems"],
        paragraphs: ["Feedback loops govern complex systems."],
        createdAt: "2026-12-26T00:00:00Z",
        updatedAt: "2026-12-27T00:00:00Z",
      },
    ],
    cornellNotes: [
      {
        id: "cn-1",
        documentId: "doc-1",
        cues: [{ question: "What is leverage?", answer: "Small shifts with big impact." }],
        summary: "Leverage points matter.",
        retelling: "Systems respond nonlinearly.",
        updatedAt: "2026-12-27T00:00:00Z",
      },
    ],
  });

  const files = buildObsidianVaultFiles(state, "2026-12-27T12:00:00Z");
  const paths = files.map((f) => f.path);
  assert.ok(paths.includes("04-复盘看板/英语精读复盘台.md"));
  assert.ok(paths.includes("01-精读文章/Systems Thinking.md"));
  assert.ok(paths.includes("02-长难句与概念/长难句库.md"));
  assert.ok(paths.includes("02-长难句与概念/概念卡片库.md"));
  assert.ok(paths.includes("03-康奈尔笔记/Systems Thinking-康奈尔笔记.md"));
  assert.ok(paths.includes("04-复盘看板/本周精读周报.md"));

  const { bytes, fileCount } = exportObsidianVaultZip(state, "2026-12-27T12:00:00Z");
  assert.equal(fileCount, 6);
  // ZIP magic bytes: PK\x03\x04 at start, PK\x05\x06 in EOCD near end
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);
  assert.equal(bytes[bytes.length - 22], 0x50);
  assert.equal(bytes[bytes.length - 21], 0x4b);
  assert.equal(bytes[bytes.length - 20], 0x05);
  assert.equal(bytes[bytes.length - 19], 0x06);

  assert.equal(checkClozeAnswer("ratified", "ratified", "ratify", "ratify"), "exact");
  assert.equal(checkClozeAnswer("RATIFY", "ratified", "ratify", "ratify"), "exact");
  assert.equal(checkClozeAnswer("ratifed", "ratified", "ratify", "ratify"), "close");
  assert.equal(checkClozeAnswer("completely", "ratified", "ratify", "ratify"), "wrong");

  const unsaved = findFrequentUnsavedLookups(
    [
      {
        id: "l1",
        documentId: "doc-1",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 10,
        mode: "word",
        selectedText: "ubiquitous",
        lemma: "ubiquitous",
        contextSentence: "Smartphones are ubiquitous.",
        translation: "无处不在的",
        source: "dict",
        createdAt: "2026-12-26T10:00:00Z",
      },
      {
        id: "l2",
        documentId: "doc-1",
        paragraphIndex: 1,
        startOffset: 0,
        endOffset: 10,
        mode: "word",
        selectedText: "ubiquitous",
        lemma: "ubiquitous",
        contextSentence: "Sensors became ubiquitous.",
        translation: "无处不在的",
        source: "dict",
        createdAt: "2026-12-27T10:00:00Z",
      },
      {
        id: "l3",
        documentId: "doc-1",
        paragraphIndex: 2,
        startOffset: 0,
        endOffset: 12,
        mode: "word",
        selectedText: "alreadySaved",
        lemma: "alreadysaved",
        contextSentence: "Already saved word.",
        translation: "已收藏",
        source: "dict",
        createdAt: "2026-12-27T11:00:00Z",
      },
      {
        id: "l4",
        documentId: "doc-1",
        paragraphIndex: 3,
        startOffset: 0,
        endOffset: 12,
        mode: "word",
        selectedText: "alreadySaved",
        lemma: "alreadysaved",
        contextSentence: "Already saved again.",
        translation: "已收藏",
        source: "dict",
        createdAt: "2026-12-27T12:00:00Z",
      },
    ],
    [
      {
        id: "v-saved",
        word: "alreadySaved",
        lemma: "alreadysaved",
        meaning: "已收藏",
        bookmarked: false,
        status: "learning",
        srsStage: 1,
        nextReviewAt: "2026-12-28T00:00:00Z",
        reviewCount: 1,
        createdAt: "2026-12-26T00:00:00Z",
      },
    ]
  );
  assert.equal(unsaved.length, 1);
  assert.equal(unsaved[0].lemma, "ubiquitous");
  assert.equal(unsaved[0].count, 2);
  assert.equal(unsaved[0].latest.id, "l2");

  const html = exportArticleToPrintableHtml({
    doc: {
      id: "doc-print",
      title: "Reading <Systems> & Craft",
      author: "Jane Doe",
      kind: "article",
      status: "done",
      bookmarked: false,
      tags: [],
      paragraphs: ["# Intro", "Complex distributed systems require deliberate observation."],
      createdAt: "2026-12-27T00:00:00Z",
      updatedAt: "2026-12-27T00:00:00Z",
    },
    highlights: [
      {
        id: "hl-w1",
        documentId: "doc-print",
        type: "word",
        selectedText: "deliberate",
        lemma: "deliberate",
        contextSentence: "Complex distributed systems require deliberate observation.",
        paragraphIndex: 1,
        startOffset: 36,
        endOffset: 46,
        createdAt: "2026-12-27T00:00:00Z",
      },
    ],
    vocabCards: [
      {
        id: "v-p1",
        word: "deliberate",
        lemma: "deliberate",
        phonetic: "dɪˈlɪbərət",
        pos: "adj.",
        meaning: "审慎的；刻意的",
        bookmarked: false,
        status: "learning",
        srsStage: 1,
        nextReviewAt: "2026-12-28T00:00:00Z",
        reviewCount: 1,
        createdAt: "2026-12-27T00:00:00Z",
      },
    ],
    translations: { "1": "复杂的分布式系统需要审慎的观察。" },
    exportedAt: "2026-12-27",
  });
  assert.ok(html.includes("Reading &lt;Systems&gt; &amp; Craft"));
  assert.ok(html.includes("复杂的分布式系统需要审慎的观察。"));
  assert.ok(html.includes("deliberate"));
  assert.ok(html.includes("@media print"));

  const easy = estimateReadingMetrics(["The cat sat on the mat. It was warm."]);
  assert.equal(easy.difficultyLabel, "轻松");
  assert.equal(easy.estimatedMinutes, 1);

  const academic = estimateReadingMetrics([
    "Methodological considerations regarding computational representations necessitate extraordinary interdisciplinary collaboration throughout contemporary architectural transformations.",
  ]);
  assert.equal(academic.difficultyLabel, "学术");
});
