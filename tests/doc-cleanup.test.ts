import test from "node:test";
import assert from "node:assert/strict";
import { cleanupLegacyDocuments, CONTENT_CLEANUP_VERSION } from "../src/lib/doc-cleanup";
import { sanitizeDocumentMeta } from "../src/lib/doc-meta";
import type { DocumentItem, KnowledgeState } from "../src/lib/types";

function makeState(docs: DocumentItem[], overrides: Partial<KnowledgeState> = {}): KnowledgeState {
  return {
    documents: docs,
    highlights: [],
    concepts: [],
    lookupHistory: [],
    vocabCards: [],
    cornellNotes: [],
    readingProgress: {},
    chatsByDoc: {},
    customSkills: [],
    settings: {
      provider: "openai-compatible",
      apiKey: "",
      baseUrl: "",
      model: "",
    },
    ...overrides,
  };
}

function makeWebDoc(id: string, paragraphs: string[], extra: Partial<DocumentItem> = {}): DocumentItem {
  return {
    id,
    title: "Designing Better Loops",
    sourceUrl: "https://cloud.google.com/blog/post",
    kind: "article",
    status: "reading",
    bookmarked: false,
    tags: ["AI"],
    paragraphs,
    meta: { contentType: "article" },
    createdAt: "2026-12-27T10:00:00.000Z",
    updatedAt: "2026-12-27T10:00:00.000Z",
    ...extra,
  };
}

test("cleanupLegacyDocuments trims trailing boilerplate and URL image captions on old web articles without touching clean docs", () => {
  const dirty = makeWebDoc("doc-web-1", [
    "# Designing Better Loops",
    "[图片]\nhttps://storage.googleapis.com/blog/hero.jpg\nhttps://storage.googleapis.com/blog/hero.jpg",
    "Verification gates keep multi-agent coding loops reliable across long software tasks.",
    "In our evaluation runs, structured memory on disk keeps constraints intact across compaction.",
    "Finally, deterministic tests catch regressions before agents move to the next milestone.",
    "Posted in",
    "• Developers & Practitioners",
    "## Related articles",
    "[图片]\nhttps://storage.googleapis.com/blog/card.jpg\nhttps://storage.googleapis.com/blog/card.jpg",
    "## Put chaos on a schedule",
  ]);
  const alreadyClean = makeWebDoc("doc-web-2", [
    "# Clean Post",
    "This article already ends cleanly with no recommendation cards or URL captions.",
  ]);

  const base = makeState([dirty, alreadyClean], {
    readingProgress: {
      "doc-web-1": {
        documentId: "doc-web-1",
        lastParagraphIndex: 9,
        maxParagraphIndex: 9,
        progressPercent: 100,
        totalReadingSeconds: 60,
        lastReadAt: "2026-12-27T10:05:00.000Z",
        openCount: 1,
      },
    },
  });

  const result = cleanupLegacyDocuments(base, "2026-12-27T13:30:00.000Z");
  assert.equal(result.cleanedDocCount, 1);
  assert.equal(result.trimmedParagraphCount, 5);
  assert.equal(result.cleanedImageCount, 1);
  assert.equal(result.state.documents[0].paragraphs.length, 5);
  assert.equal(result.state.documents[0].paragraphs[1], "[图片]\nhttps://storage.googleapis.com/blog/hero.jpg");
  assert.equal(result.state.documents[0].meta?.cleanupVersion, CONTENT_CLEANUP_VERSION);
  assert.equal(result.state.readingProgress["doc-web-1"].lastParagraphIndex, 4);
  // Untouched doc keeps exact object identity so cloudDelta skips writing it.
  assert.strictEqual(result.state.documents[1], alreadyClean);

  // Second pass is a strict no-op.
  const second = cleanupLegacyDocuments(result.state, "2026-12-27T13:31:00.000Z");
  assert.equal(second.cleanedDocCount, 0);
  assert.strictEqual(second.state, result.state);
});

test("cleanupLegacyDocuments protects trailing paragraphs that have highlights, lookup history or revisions", () => {
  const dirty = makeWebDoc("doc-web-protected", [
    "# Article",
    "First body paragraph explaining deterministic verification loops in multi-agent engineering.",
    "Second body paragraph explaining persistent memory files across context compaction events.",
    "Third body paragraph explaining production benchmark results across language ecosystems.",
    "## Related articles",
    "Recommended post with user highlight",
  ]);

  const withHighlight = makeState([dirty], {
    highlights: [
      {
        id: "hl-1",
        documentId: "doc-web-protected",
        type: "sentence",
        selectedText: "Recommended post",
        contextSentence: "Recommended post with user highlight",
        paragraphIndex: 5,
        startOffset: 0,
        endOffset: 16,
        createdAt: "2026-12-27T10:10:00.000Z",
      },
    ],
  });

  const result = cleanupLegacyDocuments(withHighlight);
  assert.equal(result.cleanedDocCount, 0);
  assert.equal(result.state.documents[0].paragraphs.length, 6);
});

test("cleanupLegacyDocuments cleans URL image captions in Markdown articles while leaving books and notes untouched", () => {
  const mdDoc: DocumentItem = {
    id: "doc-md-1",
    title: "Architecture Notes",
    kind: "article",
    status: "unread",
    bookmarked: false,
    tags: [],
    paragraphs: [
      "[图片]\nhttps://cdn.example.com/diagram.png\nhttps://cdn.example.com/diagram.png",
      "Main explanation paragraph.",
    ],
    meta: { contentType: "article" },
    createdAt: "2026-12-27T10:00:00.000Z",
    updatedAt: "2026-12-27T10:00:00.000Z",
  };
  const bookDoc: DocumentItem = {
    id: "doc-book-1",
    title: "Sherlock Holmes",
    kind: "article",
    status: "reading",
    bookmarked: false,
    tags: [],
    paragraphs: [
      "[图片]\nhttps://cdn.example.com/cover.jpg\nhttps://cdn.example.com/cover.jpg",
      "Chapter text.",
      "## Related articles",
      "Should never touch books.",
    ],
    meta: { contentType: "book" },
    createdAt: "2026-12-27T10:00:00.000Z",
    updatedAt: "2026-12-27T10:00:00.000Z",
  };

  const base = makeState([mdDoc, bookDoc]);
  const res = cleanupLegacyDocuments(base);
  assert.equal(res.cleanedDocCount, 1);
  assert.equal(res.cleanedImageCount, 1);
  assert.equal(res.state.documents[0].paragraphs[0], "[图片]\nhttps://cdn.example.com/diagram.png");
  assert.strictEqual(res.state.documents[1], bookDoc);
  assert.equal(sanitizeDocumentMeta({ cleanupVersion: 1 }).cleanupVersion, 1);
});
