import test from "node:test";
import assert from "node:assert/strict";
import {
  extractPublishedDateFromParagraphs,
  extractPublishedDateFromUrl,
  normalizePublishedAt,
  parsePdfMetadataDate,
} from "../src/lib/publish-date";
import { parseHtmlArticle } from "../src/lib/html-import";
import { sanitizeDocumentMeta } from "../src/lib/doc-meta";
import { cleanupLegacyDocuments } from "../src/lib/doc-cleanup";
import type { DocumentItem, KnowledgeState } from "../src/lib/types";

test("normalizePublishedAt normalizes ISO, English, Chinese, year-only and PDF dates while rejecting invalid inputs", () => {
  assert.equal(normalizePublishedAt("2026-12-11T08:30:00Z"), "2026-12-11");
  assert.equal(normalizePublishedAt("December 11, 2026"), "2026-12-11");
  assert.equal(normalizePublishedAt("Published on Dec 5, 2025"), "2025-12-05");
  assert.equal(normalizePublishedAt("11 Dec 2026"), "2026-12-11");
  assert.equal(normalizePublishedAt("2026年12月11日"), "2026-12-11");
  assert.equal(normalizePublishedAt("2026年3月"), "2026-03");
  assert.equal(normalizePublishedAt("2024"), "2024");
  assert.equal(parsePdfMetadataDate("D:20250419143022+08'00'"), "2025-04-19");
  assert.equal(normalizePublishedAt("2026-02-30"), undefined);
  assert.equal(normalizePublishedAt("not a date"), undefined);
});

test("extractPublishedDateFromUrl and paragraph extractors handle blogs, arXiv, copyright and ignore body prose", () => {
  assert.equal(extractPublishedDateFromUrl("https://example.com/2026/12/11/my-post"), "2026-12-11");
  assert.equal(extractPublishedDateFromUrl("https://example.com/posts/2025-07-04-notes"), "2025-07-04");
  assert.equal(
    extractPublishedDateFromParagraphs(["Developers & Practitioners", "# Title", "December 11, 2026", "Body text."], {
      mode: "web",
    }),
    "2026-12-11"
  );
  // Historical year inside body prose must not be misread as publication date.
  assert.equal(
    extractPublishedDateFromParagraphs([
      "IN the year 1878 I took my degree of Doctor of Medicine of the University of London.",
    ], { mode: "web" }),
    undefined
  );
  assert.equal(
    extractPublishedDateFromParagraphs(["Attention Is All You Need", "arXiv:1706.03762v7"], { mode: "pdf" }),
    "2017-06"
  );
  assert.equal(
    extractPublishedDateFromParagraphs(["版权信息", "Copyright © 2019, 2023 Acme Press"], { mode: "pdf" }),
    "2023"
  );
  assert.equal(
    extractPublishedDateFromParagraphs(["图书在版编目", "2024年3月第1版"], { mode: "pdf" }),
    "2024-03"
  );
});

test("parseHtmlArticle extracts publishedAt from JSON-LD, meta tags, time element and body fallback", () => {
  const fromJsonLd = parseHtmlArticle(`
    <html><head>
      <script type="application/ld+json">{"@type":"Article","datePublished":"2026-12-11T10:00:00Z"}</script>
    </head><body><main><h1>Post</h1><p>Body content here.</p></main></body></html>
  `, { sourceUrl: "https://example.com/post" });
  assert.equal(fromJsonLd.publishedAt, "2026-12-11");
  assert.equal(fromJsonLd.meta.publishedAt, "2026-12-11");

  const fromMeta = parseHtmlArticle(`
    <html><head><meta property="article:published_time" content="2025-08-19T00:00:00Z"></head>
    <body><article><h1>Post</h1><p>Body.</p></article></body></html>
  `);
  assert.equal(fromMeta.publishedAt, "2025-08-19");

  const fromTime = parseHtmlArticle(`
    <html><body><article><h1>Post</h1><time datetime="2024-11-03">Nov 3, 2024</time><p>Body.</p></article></body></html>
  `);
  assert.equal(fromTime.publishedAt, "2024-11-03");

  assert.equal(sanitizeDocumentMeta({ publishedAt: "2026-12-11T09:00:00Z" }).publishedAt, "2026-12-11");
});

test("cleanupLegacyDocuments automatically backfills publishedAt on existing web articles", () => {
  const legacyWeb: DocumentItem = {
    id: "doc-old-gcb",
    title: "Designing Better Loops",
    sourceUrl: "https://cloud.google.com/blog/post",
    kind: "article",
    status: "reading",
    bookmarked: false,
    tags: ["AI"],
    paragraphs: [
      "Developers & Practitioners",
      "# Designing Better Loops",
      "December 11, 2026",
      "Main article content paragraph.",
    ],
    meta: { contentType: "article", cleanupVersion: 1 },
    createdAt: "2026-12-27T10:00:00.000Z",
    updatedAt: "2026-12-27T10:00:00.000Z",
  };

  const state: KnowledgeState = {
    documents: [legacyWeb],
    highlights: [],
    concepts: [],
    lookupHistory: [],
    vocabCards: [],
    cornellNotes: [],
    readingProgress: {},
    chatsByDoc: {},
    customSkills: [],
    settings: { provider: "openai-compatible", apiKey: "", baseUrl: "", model: "" },
  };

  const res = cleanupLegacyDocuments(state);
  assert.equal(res.cleanedDocCount, 1);
  assert.equal(res.backfilledDateCount, 1);
  assert.equal(res.state.documents[0].meta?.publishedAt, "2026-12-11");
});
