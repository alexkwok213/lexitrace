import assert from "node:assert/strict";
import test from "node:test";
import {
  formatImageParagraph,
  isImageParagraph,
  isNonTextParagraph,
  parseImageParagraph,
} from "../src/lib/media-blocks";
import {
  extractImageRefsFromMarkdown,
  parseMarkdownDocument,
} from "../src/lib/markdown";
import {
  reconstructPageParagraphs,
  splitPdfPagesIntoChapters,
  stripRepeatedRunningHeaders,
} from "../src/lib/pdf-parser";
import {
  parseDataUrl,
  readLocalAsset,
  sanitizeAssetFilename,
} from "../src/lib/asset-storage";

test("media-blocks formats and parses image blocks cleanly", () => {
  const formatted = formatImageParagraph("/api/assets/local/doc-1/abc.png", "Architecture diagram");
  assert.equal(isImageParagraph(formatted), true);
  assert.equal(isNonTextParagraph(formatted), true);
  assert.deepEqual(parseImageParagraph(formatted), {
    url: "/api/assets/local/doc-1/abc.png",
    alt: "Architecture diagram",
  });

  const noAlt = formatImageParagraph("https://example.com/pic.jpg");
  assert.deepEqual(parseImageParagraph(noAlt), {
    url: "https://example.com/pic.jpg",
    alt: "",
  });
});

test("markdown extracts and resolves standard, Obsidian wiki, and HTML images", () => {
  const md = `---
title: Illustrated Guide
author: Alex
---

Intro paragraph explaining the concept clearly.

![System Overview](./images/arch.png)

Middle paragraph with inline ![[diagram 1.webp|Flow chart]] and trailing explanation sentence.

<img src="https://cdn.example.com/photo.jpg" alt="Remote photo" />
`;

  const refs = extractImageRefsFromMarkdown(md);
  assert.deepEqual(refs, [
    "./images/arch.png",
    "diagram 1.webp",
    "https://cdn.example.com/photo.jpg",
  ]);

  const map: Record<string, string> = {
    "./images/arch.png": "/api/assets/local/doc-1/arch.png",
    "diagram 1.webp": "/api/assets/local/doc-1/diagram1.webp",
    "https://cdn.example.com/photo.jpg": "https://cdn.example.com/photo.jpg",
  };

  const parsed = parseMarkdownDocument(md, "guide.md", {
    resolveImageUrl: (src) => map[src] || null,
  });

  assert.equal(parsed.title, "Illustrated Guide");
  assert.equal(parsed.author, "Alex");
  assert.deepEqual(parsed.paragraphs, [
    "Intro paragraph explaining the concept clearly.",
    "[图片]\n/api/assets/local/doc-1/arch.png\nSystem Overview",
    "Middle paragraph with inline",
    "[图片]\n/api/assets/local/doc-1/diagram1.webp\nFlow chart",
    "and trailing explanation sentence.",
    "[图片]\nhttps://cdn.example.com/photo.jpg\nRemote photo",
  ]);
});

test("pdf-parser reconstructs hyphenated wraps, headings, and splits chapters by outline", () => {
  const page1 = reconstructPageParagraphs([
    { str: "Chapter 1: Foundations", x: 50, y: 760, height: 18 },
    { str: "Modern distributed systems rely on architec-", x: 50, y: 720, height: 11 },
    { str: "tural invariants to remain predictable.", x: 50, y: 706, height: 11 },
    { str: "This second paragraph starts after a larger vertical gap.", x: 50, y: 675, height: 11 },
    { str: "1", x: 290, y: 30, height: 10 },
  ]);

  assert.deepEqual(page1, [
    "## Chapter 1: Foundations",
    "Modern distributed systems rely on architectural invariants to remain predictable.",
    "This second paragraph starts after a larger vertical gap.",
  ]);

  const rawPages = Array.from({ length: 25 }, (_, i) => [
    "Designing Data Systems",
    `Content paragraph on page ${i + 1} with enough words to count cleanly.`,
    `Footer ${i + 1}`,
  ]);

  const cleanedPages = stripRepeatedRunningHeaders(rawPages);
  assert.equal(cleanedPages[0].includes("Designing Data Systems"), false);
  assert.equal(cleanedPages[0].some((p) => p.startsWith("Footer")), false);

  const chapters = splitPdfPagesIntoChapters({
    bookTitle: "DDIA",
    pageParagraphs: cleanedPages,
    outline: [
      { title: "Chapter 1", pageNumber: 3 },
      { title: "Chapter 2", pageNumber: 12 },
    ],
    mode: "auto",
  });

  assert.equal(chapters.length, 3); // Front Matter (1-2) + Ch 1 (3-11) + Ch 2 (12-25)
  assert.equal(chapters[0].startPage, 1);
  assert.equal(chapters[0].endPage, 2);
  assert.equal(chapters[1].title, "DDIA · Chapter 1");
  assert.equal(chapters[1].startPage, 3);
  assert.equal(chapters[1].endPage, 11);
  assert.equal(chapters[2].startPage, 12);
  assert.equal(chapters[2].endPage, 25);
});

test("asset-storage sanitizes filenames, parses data URLs, and blocks path traversal", () => {
  assert.equal(sanitizeAssetFilename("../../etc/passwd.png"), "passwd.png");
  assert.equal(sanitizeAssetFilename("图 1 (final).webp"), "1__final.webp");

  const onePixelPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2S8AAAAASUVORK5CYII=";
  const parsed = parseDataUrl(onePixelPng);
  assert.ok(parsed);
  assert.equal(parsed.mimeType, "image/png");
  assert.equal(parsed.ext, ".png");
  assert.ok(parsed.buffer.length > 0);

  // Path traversal attempt must return null
  assert.equal(readLocalAsset("doc-1", "../knowledge-db.json"), null);
});
