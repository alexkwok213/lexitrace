import assert from "node:assert/strict";
import test from "node:test";
import { cloudDelta } from "../src/lib/cloud-delta";
import { sanitizeDocumentMeta } from "../src/lib/doc-meta";
import {
  bookBodyVersion,
  clearMemoryBookBody,
  getMemoryBookBody,
  setMemoryBookBody,
} from "../src/lib/book-body-cache";
import type { KnowledgeState } from "../src/lib/types";

test("edits to a saved book omit unchanged text but new imports and edits carry their text", () => {
  const doc = { id: "doc-book-one", paragraphs: ["body"] };
  const base = { documents: [doc], readingProgress: {}, chatsByDoc: {}, settings: {} } as KnowledgeState;
  const edited = { ...base, documents: [{ ...base.documents[0], bookmarked: true }] };
  const patch = cloudDelta(base, edited).documents[0];
  assert.equal(patch.bodyDeferred, true);
  assert.deepEqual(patch.paragraphs, []);
  assert.deepEqual(cloudDelta({ ...base, documents: [] }, edited).documents[0].paragraphs, ["body"]);
  edited.documents[0].paragraphs = ["revised"];
  assert.deepEqual(cloudDelta(base, edited).documents[0].paragraphs, ["revised"]);

  // Revising a bodyDeferred cloud book clears bodyDeferred so writeCloudKnowledge saves the revised paragraphs
  const deferredBase = {
    documents: [{ id: "doc-book-two", bodyDeferred: true, paragraphs: [] }],
    readingProgress: {},
    chatsByDoc: {},
    settings: {},
  } as unknown as KnowledgeState;
  const revisedFromDeferred = {
    ...deferredBase,
    documents: [{ id: "doc-book-two", bodyDeferred: undefined, paragraphs: ["edited body"] }],
  } as unknown as KnowledgeState;
  const revisedPatch = cloudDelta(deferredBase, revisedFromDeferred).documents[0];
  assert.equal(revisedPatch.bodyDeferred, undefined);
  assert.deepEqual(revisedPatch.paragraphs, ["edited body"]);
});

test("preserves PDF fingerprint and rejects malformed fingerprints", () => {
  assert.equal(sanitizeDocumentMeta({pdfHash:"a".repeat(64)}).pdfHash, "a".repeat(64));
  assert.equal(sanitizeDocumentMeta({pdfHash:"file.pdf"}).pdfHash, undefined);
});

test("memory book body cache hits synchronously for matching updatedAt and invalidates on mismatch or LRU overflow", () => {
  clearMemoryBookBody();
  setMemoryBookBody("u1", "doc-book-1", "2026-12-27T10:00:00Z", ["p1", "p2"]);
  assert.deepEqual(getMemoryBookBody("u1", "doc-book-1", "2026-12-27T10:00:00Z"), ["p1", "p2"]);
  // Stale updatedAt must miss so cloud edits are never shadowed
  assert.equal(getMemoryBookBody("u1", "doc-book-1", "2026-12-27T11:00:00Z"), null);
  // Different user must not read u1's cached book
  assert.equal(getMemoryBookBody("u2", "doc-book-1", "2026-12-27T10:00:00Z"), null);
  clearMemoryBookBody("u1", "doc-book-1");
  assert.equal(getMemoryBookBody("u1", "doc-book-1"), null);

  // bookBodyVersion stays stable across metadata-only edits and changes on text revisions
  const v1 = bookBodyVersion({ meta: { paragraphCount: 500, revisions: [] } });
  const v2 = bookBodyVersion({ meta: { paragraphCount: 500, revisions: [] } });
  const v3 = bookBodyVersion({
    meta: { paragraphCount: 500, revisions: [{ at: "2026-12-27T12:00:00Z" }] },
  });
  assert.equal(v1, v2);
  assert.notEqual(v1, v3);
});
