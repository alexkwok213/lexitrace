import assert from "node:assert/strict";
import test from "node:test";
import { cloudDelta } from "../src/lib/cloud-delta";
import { sanitizeDocumentMeta } from "../src/lib/doc-meta";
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
