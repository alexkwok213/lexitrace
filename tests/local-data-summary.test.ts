import assert from "node:assert/strict";
import test from "node:test";
import {
  hasMeaningfulLocalData,
  summarizeState,
  sanitizeLocalStateForMigration,
  formatLocalSummaryParts,
} from "../src/lib/local-data-summary";
import { createStarterDocuments } from "../src/lib/starter-library";
import type { DocumentItem, KnowledgeState } from "../src/lib/types";

function makeState(overrides: Partial<KnowledgeState> = {}): KnowledgeState {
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
    settings: {} as KnowledgeState["settings"],
    ...overrides,
  };
}

function makeRealDoc(id = "doc-local-1"): DocumentItem {
  return {
    id,
    title: "My imported essay",
    kind: "article",
    status: "unread",
    bookmarked: false,
    tags: [],
    paragraphs: ["Hello world."],
    createdAt: "2026-12-26T00:00:00.000Z",
    updatedAt: "2026-12-26T00:00:00.000Z",
  };
}

test("pure untouched starter docs with built-in summary are not counted as local user docs", () => {
  const starters = createStarterDocuments("2026-12-26T00:00:00.000Z");
  assert.equal(starters.length, 3);
  assert.ok(starters.every((d) => Boolean(d.summary)), "starter docs carry preset summaries");

  const state = makeState({
    documents: starters,
    readingProgress: {
      [starters[0].id]: {
        documentId: starters[0].id,
        lastParagraphIndex: 0,
        maxParagraphIndex: 2,
        progressPercent: 5,
        totalReadingSeconds: 125,
        lastReadAt: "2026-12-26T00:01:00.000Z",
        openCount: 1,
      },
    },
  });

  const sum = summarizeState(state);
  assert.equal(sum.documents, 0);
  assert.equal(sum.exists, false);
  assert.equal(hasMeaningfulLocalData(state), false);

  const clean = sanitizeLocalStateForMigration(state);
  assert.equal(clean.documents.length, 0);
  assert.deepEqual(clean.readingProgress, {});
});

test("real local docs are counted and pure starter docs stripped before cloud merge", () => {
  const starters = createStarterDocuments("2026-12-26T00:00:00.000Z");
  const state = makeState({
    documents: [...starters, makeRealDoc("doc-local-a"), makeRealDoc("doc-local-b")],
  });

  assert.equal(summarizeState(state).documents, 2);
  assert.equal(hasMeaningfulLocalData(state), true);

  const clean = sanitizeLocalStateForMigration(state);
  assert.deepEqual(
    clean.documents.map((d) => d.id).sort(),
    ["doc-local-a", "doc-local-b"]
  );
});

test("starter doc with user highlight is kept along with its highlights (no silent loss)", () => {
  const starters = createStarterDocuments("2026-12-26T00:00:00.000Z");
  const state = makeState({
    documents: starters,
    highlights: [
      {
        id: "hl-1",
        documentId: starters[0].id,
        type: "sentence",
        selectedText: "experiment",
        contextSentence: "an experiment",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 10,
        createdAt: "2026-12-26T00:02:00.000Z",
      },
    ],
  });

  assert.equal(summarizeState(state).documents, 1);
  const clean = sanitizeLocalStateForMigration(state);
  assert.deepEqual(
    clean.documents.map((d) => d.id),
    [starters[0].id]
  );
  assert.equal(clean.highlights.length, 1);
});

test("formatLocalSummaryParts only lists non-zero categories", () => {
  assert.deepEqual(
    formatLocalSummaryParts({
      exists: true,
      documents: 0,
      vocabCards: 3,
      highlights: 0,
      concepts: 0,
      lookupHistory: 2,
    }),
    ["3 张词卡", "2 条查词记录"]
  );
  assert.deepEqual(
    formatLocalSummaryParts({
      exists: false,
      documents: 0,
      vocabCards: 0,
      highlights: 0,
      concepts: 0,
      lookupHistory: 0,
    }),
    []
  );
});
