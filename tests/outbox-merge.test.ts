import assert from "node:assert/strict";
import test from "node:test";
import { mergeUnflushedOutbox } from "../src/lib/outbox-merge";
import type { DocumentItem, KnowledgeState } from "../src/lib/types";

function mkDoc(id: string, title: string, createdAt = "2026-12-26T00:00:00.000Z"): DocumentItem {
  return {
    id,
    title,
    subtitle: "",
    sourceType: "pdf",
    paragraphs: ["para 1", "para 2"],
    wordCount: 4,
    createdAt,
    status: "unread",
    bookmarked: false,
  } as unknown as DocumentItem;
}

function mkState(docs: DocumentItem[]): KnowledgeState {
  return {
    documents: docs,
    highlights: [],
    vocabCards: [],
    concepts: [],
    cornellNotes: [],
    chatsByDoc: {},
    lookupHistory: [],
    readingProgress: {},
    customSkills: [],
    settings: { apiKey: "" } as unknown as KnowledgeState["settings"],
  };
}

test("mergeUnflushedOutbox ignores stale outbox subset so cloud PDF and new edits survive", () => {
  const cloudDocs = [mkDoc("doc-pdf", "如何创立一家AI驱动的公司"), mkDoc("a", "A"), mkDoc("b", "B")];
  const server = mkState(cloudDocs);
  const staleOutbox = mkState([mkDoc("a", "A"), mkDoc("b", "B")]);
  const out = mergeUnflushedOutbox(server, staleOutbox);
  assert.equal(out, server, "returns identical server reference when nothing to recover");
  assert.equal(out.documents.length, 3);
  assert.ok(out.documents.some((d) => d.id === "doc-pdf"));
});

test("mergeUnflushedOutbox never resurrects deleted starter samples or overwrites same-id cloud docs", () => {
  const serverVersion = mkDoc("keep", "Server version");
  serverVersion.paragraphs = ["cloud edited paragraph"];
  const server = mkState([serverVersion, mkDoc("pdf", "我的书")]);
  const outboxDoc = mkDoc("keep", "Stale outbox title");
  outboxDoc.paragraphs = ["old local paragraph"];
  const outbox = mkState([
    outboxDoc,
    mkDoc("doc-starter-harness", "Sample article"),
    mkDoc("pdf-dup", "我的书"),
  ]);
  const merged = mergeUnflushedOutbox(server, outbox);
  assert.equal(merged, server, "same-id doc, starter sample and duplicate-title doc are all skipped");
  assert.equal(merged.documents[0].paragraphs[0], "cloud edited paragraph");
});

test("mergeUnflushedOutbox recovers genuinely unsaved uploaded PDF and its highlights without mutating inputs", () => {
  const existing = mkDoc("md-1", "Existing markdown");
  const server = mkState([existing]);
  const pdf = mkDoc("doc-pdf-123", "如何创立一家AI驱动的公司", "2026-12-26T07:16:04.000Z");
  const outbox = mkState([pdf, mkDoc("doc-starter-abc", "Starter")]);
  outbox.highlights = [
    {
      id: "hl-new",
      documentId: "doc-pdf-123",
      selectedText: "Playbook",
    } as unknown as KnowledgeState["highlights"][number],
    {
      id: "hl-unrelated",
      documentId: "doc-starter-abc",
      selectedText: "Starter highlight",
    } as unknown as KnowledgeState["highlights"][number],
  ];
  outbox.readingProgress = {
    "doc-pdf-123": { documentId: "doc-pdf-123", progressPercent: 5 } as unknown as KnowledgeState["readingProgress"][string],
  };

  const merged = mergeUnflushedOutbox(server, outbox);
  assert.notEqual(merged, server);
  assert.deepEqual(merged.documents.map((d) => d.id), ["doc-pdf-123", "md-1"]);
  assert.equal(merged.highlights.length, 1);
  assert.equal(merged.highlights[0].id, "hl-new");
  assert.ok(merged.readingProgress["doc-pdf-123"]);
  assert.equal(server.documents.length, 1, "server object is not mutated");
  assert.equal(outbox.documents.length, 2, "outbox object is not mutated");
});

test("recover a newer page turn without replacing the saved document or rolling progress back", () => {
  const saved = mkState([mkDoc("doc-book-1", "Book")]);
  const pending = mkState([mkDoc("doc-book-1", "Old title")]);
  const progress = {
    documentId: "doc-book-1", lastParagraphIndex: 806, maxParagraphIndex: 806,
    progressPercent: 6, totalReadingSeconds: 90, openCount: 1, lastReadAt: "2026-12-27T12:00:00Z",
  };
  pending.readingProgress[progress.documentId] = progress;
  const merged = mergeUnflushedOutbox(saved, pending);
  assert.equal(merged.readingProgress[progress.documentId]?.lastParagraphIndex, 806);
  assert.equal(merged.documents[0].title, "Book");
  assert.equal(mergeUnflushedOutbox(merged, saved), merged);
});
