import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTombstoneIndex,
  cleanIdList,
  createEmptyPendingDeletions,
  filterRowsByTombstones,
  mergePendingDeletionSets,
  parsePendingDeletionRecord,
  planSafeDocumentMerge,
  removeSentDeletions,
  serializePendingDeletionSets,
  snapshotDeletionPayload,
} from "../src/lib/sync-tombstones";
import { mergeUnflushedOutbox } from "../src/lib/outbox-merge";
import type { DocumentItem, KnowledgeState } from "../src/lib/types";

const NOW = "2026-12-26T16:00:00.000Z";

function row(id: string, iso = "2026-12-26T12:00:00.000Z") {
  return { id, updated_at: iso, title: id, paragraphs: [] };
}

test("stale snapshot missing newer books never deletes them implicitly", () => {
  const newChapterIds = Array.from({ length: 8 }, (_, i) => `new-ch-${i}`);
  const mdIds = ["md-1", "md-2", "md-3", "md-4"];
  const dbIds = [...newChapterIds, "old-pdf-1", ...mdIds];
  const dbUpdated = new Map(dbIds.map((id) => [id, Date.parse("2026-12-26T12:00:00.000Z")]));

  // Old tab still has the pre-cleanup 5 docs (old-pdf-1 + 4 md), sends NO explicit deletions.
  const incoming = ["old-pdf-1", ...mdIds].map((id) => row(id));

  const plan = planSafeDocumentMerge({
    incomingRows: incoming,
    dbDocIds: dbIds,
    dbDocUpdatedMs: dbUpdated,
    tombstones: new Map(),
    deletions: undefined,
    nowIso: NOW,
  });

  assert.deepEqual(plan.docIdsToDelete, [], "no implicit deletion of rows absent from snapshot");
  for (const id of newChapterIds) {
    assert.ok(plan.allowedDocIds.has(id), `new chapter ${id} remains allowed on server`);
  }
  assert.equal(plan.tombstoneUpserts.length, 0, "no tombstones written for implicit snapshot absence");
});

test("explicit document deletion writes tombstone and blocks stale tab resurrection + orphan children", () => {
  const now = NOW;
  const first = planSafeDocumentMerge({
    incomingRows: [row("old-pdf-1"), row("md-1")],
    dbDocIds: ["old-pdf-1", "md-1", "new-ch-1"],
    dbDocUpdatedMs: new Map([
      ["old-pdf-1", Date.parse("2026-12-26T12:00:00.000Z")],
      ["md-1", Date.parse("2026-12-26T12:00:00.000Z")],
    ]),
    tombstones: new Map(),
    deletions: { docIds: ["old-pdf-1"] },
    nowIso: now,
  });

  assert.deepEqual(first.docIdsToDelete, ["old-pdf-1"]);
  assert.ok(first.tombstoneUpserts.some((t) => t.entity_type === "document" && t.entity_id === "old-pdf-1"));
  assert.ok(!first.allowedDocIds.has("old-pdf-1"), "deleted doc id not allowed for child upserts");

  // Persist tombstones in simulated DB, then a stale tab uploads old-pdf-1 (with 4 min old updatedAt).
  const dbTombs = buildTombstoneIndex([
    ...first.tombstoneUpserts.map((t) => ({ ...t })),
  ]);
  const staleTab = planSafeDocumentMerge({
    incomingRows: [row("old-pdf-1"), row("md-1")],
    dbDocIds: ["md-1", "new-ch-1"],
    dbDocUpdatedMs: new Map([["md-1", Date.parse("2026-12-26T12:00:00.000Z")]]),
    tombstones: dbTombs,
    deletions: {},
    nowIso: "2026-12-26T16:05:00.000Z",
  });

  assert.deepEqual(staleTab.docIdsToDelete, [], "stale tab still does not delete anything implicitly");
  assert.deepEqual(staleTab.docRowsToUpsert.map((r) => r.id), ["md-1"], "resurrected doc skipped from upsert");
  assert.deepEqual(staleTab.tombstonedDocIds, ["old-pdf-1"]);
  assert.ok(!staleTab.allowedDocIds.has("old-pdf-1"), "children of tombstoned doc cannot be inserted either");
  assert.ok(staleTab.allowedDocIds.has("new-ch-1"), "new chapters remain untouched");
});

test("explicitly edited document newer than tombstone can recreate itself and clears tombstone", () => {
  const dbTombs = buildTombstoneIndex([
    { entity_type: "document", entity_id: "doc-1", deleted_at: NOW },
  ]);
  const afterIso = "2026-12-26T16:01:00.000Z"; // 60s later, > 5s grace
  const plan = planSafeDocumentMerge({
    incomingRows: [row("doc-1", afterIso)],
    dbDocIds: [],
    dbDocUpdatedMs: new Map(),
    tombstones: dbTombs,
    deletions: {},
    nowIso: "2026-12-26T16:01:01.000Z",
  });
  assert.deepEqual(plan.clearedDocTombstoneIds, ["doc-1"]);
  assert.equal(plan.docRowsToUpsert.length, 1);
  assert.ok(plan.allowedDocIds.has("doc-1"));
  assert.ok(!plan.mergedTombstones.has("document:doc-1"));
});

test("newer DB document row is never overwritten by older snapshot", () => {
  const plan = planSafeDocumentMerge({
    incomingRows: [row("doc-1", "2026-12-26T12:00:00.000Z")],
    dbDocIds: ["doc-1"],
    dbDocUpdatedMs: new Map([["doc-1", Date.parse("2026-12-26T15:00:00.000Z")]]),
    tombstones: new Map(),
    deletions: {},
    nowIso: NOW,
  });
  assert.equal(plan.docRowsToUpsert.length, 0);
  assert.deepEqual(plan.ignoredStaleDocIds, ["doc-1"]);
  assert.ok(plan.allowedDocIds.has("doc-1"), "doc still exists and accepts child rows");
});

test("child tombstones filter highlight/vocab_card/concept/lookup resurrection and cleanIdList sanitizes", () => {
  const tombs = buildTombstoneIndex([
    { entity_type: "highlight", entity_id: "h1", deleted_at: NOW },
    { entity_type: "vocab_card", entity_id: "v1", deleted_at: NOW },
    { entity_type: "concept", entity_id: "c1", deleted_at: NOW },
    { entity_type: "lookup", entity_id: "l1", deleted_at: NOW },
  ]);
  const rows = [{ id: "h1" }, { id: "h2" }];
  assert.deepEqual(filterRowsByTombstones(rows, "highlight", tombs), [{ id: "h2" }]);
  assert.deepEqual(
    filterRowsByTombstones([{ id: "v1" }, { id: "v2" }], "vocab_card", tombs),
    [{ id: "v2" }]
  );
  assert.deepEqual(
    filterRowsByTombstones([{ id: "c1" }, { id: "c2" }], "concept", tombs),
    [{ id: "c2" }]
  );
  assert.deepEqual(
    filterRowsByTombstones([{ id: "l1" }, { id: "l2" }], "lookup", tombs),
    [{ id: "l2" }]
  );

  assert.deepEqual(cleanIdList(["a", "a", "", "  b ", 123, null, "x".repeat(201)]), ["a", "b"]);
  assert.deepEqual(cleanIdList("not-array"), []);
  assert.deepEqual(cleanIdList(["1", "2", "3"], 2), ["1", "2"]);
});

test("pending deletion persistence and ack removal keep concurrently added deletions", () => {
  const sets = createEmptyPendingDeletions();
  sets.docIds.add("d1");
  sets.docIds.add("d2");
  sets.highlightIds.add("h1");
  sets.vocabIds.add("v1");
  sets.lookupIds.add("l1");
  sets.conceptIds.add("c1");

  const serialized = serializePendingDeletionSets(sets);
  assert.ok(serialized);
  const parsed = parsePendingDeletionRecord(serialized);
  assert.ok(parsed);
  const mergedTarget = createEmptyPendingDeletions();
  mergedTarget.docIds.add("d0");
  mergePendingDeletionSets(mergedTarget, parsed);
  assert.deepEqual(Array.from(mergedTarget.docIds).sort(), ["d0", "d1", "d2"]);

  const sent = snapshotDeletionPayload(parsed);
  assert.equal(sent.vocabCardIds.length, 1);
  assert.equal(sent.conceptIds.length, 1);
  assert.equal(sent.lookupIds.length, 1);
  // While request is in flight, user deletes one more doc.
  sets.docIds.add("d3");
  removeSentDeletions(sets, sent);
  assert.deepEqual(Array.from(sets.docIds), ["d3"], "d1/d2 acked and removed; d3 added during flight kept");
  assert.equal(sets.highlightIds.size, 0);
  assert.equal(serializePendingDeletionSets(createEmptyPendingDeletions()), null);
  assert.equal(parsePendingDeletionRecord("{bad json"), null);
});

function mkDoc(id: string, title: string): DocumentItem {
  return {
    id,
    title,
    subtitle: "",
    sourceType: "pdf",
    paragraphs: ["p"],
    wordCount: 1,
    createdAt: "2026-12-26T00:00:00.000Z",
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

test("mergeUnflushedOutbox honors excludeDocIds for explicitly deleted docs", () => {
  const server = mkState([mkDoc("keep-1", "保留文档")]);
  const outbox = mkState([mkDoc("del-1", "刚删掉的旧版"), mkDoc("recover-1", "未同步新书")]);
  const out = mergeUnflushedOutbox(server, outbox, ["del-1"]);
  const ids = out.documents.map((d) => d.id);
  assert.ok(ids.includes("keep-1"));
  assert.ok(ids.includes("recover-1"));
  assert.ok(!ids.includes("del-1"));
});
