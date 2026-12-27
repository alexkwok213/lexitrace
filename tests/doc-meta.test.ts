import assert from "node:assert/strict";
import test from "node:test";
import {
  buildBookFromChapterDrafts,
  cleanTags,
  extractDocToc,
  getCleanCardSubtitle,
  inferDocumentCategory,
  mergeDocsIntoBook,
  normalizeTextSpaces,
} from "../src/lib/doc-meta";
import { detectTocOutline } from "../src/lib/pdf-parser";
import type { DocumentItem } from "../src/lib/types";

test("cleanTags strips junk PDF defaults and long book titles and splits Chinese/English commas", () => {
  const tags = cleanTags("创业，AI, PDF, 如何创立一家AI驱动的公司完整副标题超长截断测试字符串, 创业, 产品");
  assert.deepEqual(tags, ["创业", "AI", "产品"]);
});

test("normalizeTextSpaces converts narrow/nbsp spaces to normal single spaces", () => {
  assert.equal(normalizeTextSpaces(" 如何创立一家\u202fAI\u00a0驱动的公司 "), "如何创立一家 AI 驱动的公司");
});

test("inferDocumentCategory classifies Founder's Playbook as 创业商业 rather than AI", () => {
  const sample = Array.from(
    { length: 10 },
    () =>
      "The startup lifecycle for a founder is changing. From idea stage and MVP stage to launch stage and scale stage, every founder must find product-market fit before scaling."
  ).join(" ");
  assert.equal(inferDocumentCategory("如何创立一家AI驱动的公司", sample), "创业商业");
});

test("inferDocumentCategory classifies AI agent / coding articles sensibly", () => {
  const aiSample = "Large language models and AI agents use prompting, context window, tokens and inference with Claude and OpenAI models.";
  assert.equal(inferDocumentCategory("Agent harness design", aiSample), "人工智能");
  const swSample = "Benchmark for software engineering pull requests, repository code testing and merged pull requests latency.";
  assert.equal(inferDocumentCategory("Uber SWE Benchmark", swSample), "软件工程");
});

test("buildBookFromChapterDrafts produces ONE book with accurate chapter/section indices and images intact", () => {
  const imgBlock = "[图片]\ndata:image/webp;base64,AAAA\n";
  const book = buildBookFromChapterDrafts({
    bookTitle: "如何创立一家\u202fAI 驱动的公司",
    author: "",
    tags: "",
    chapters: [
      {
        title: "Idea Stage",
        startPage: 5,
        endPage: 10,
        paragraphs: [imgBlock, "Idea Stage", "## Finding an idea", "Good ideas start small and specific."],
      },
      {
        title: "MVP stage",
        startPage: 11,
        endPage: 15,
        paragraphs: ["## Build fast", "Ship to real startup users quickly."],
      },
    ],
    id: "doc-book-test",
    nowIso: "2026-12-26T11:00:00.000Z",
  });

  assert.equal(book.title, "如何创立一家 AI 驱动的公司");
  assert.equal(book.meta?.contentType, "book");
  assert.equal(book.author, undefined);
  assert.equal(book.subtitle, undefined);
  assert.ok(!book.paragraphs.some((p) => p === "Idea Stage" && !p.startsWith("#")));
  assert.ok(book.paragraphs.includes(imgBlock));

  const l1 = (book.meta?.chapters || []).filter((c) => c.level === 1);
  assert.equal(l1.length, 2);
  assert.equal(l1[0].title, "Idea Stage");
  assert.equal(l1[0].paragraphIndex, 0);
  assert.equal(book.paragraphs[l1[0].paragraphIndex], "# Idea Stage");
  assert.equal(l1[1].title, "MVP stage");
  assert.equal(book.paragraphs[l1[1].paragraphIndex], "# MVP stage");

  const toc = extractDocToc(book);
  assert.ok(toc.length >= 4);
  for (const item of toc) {
    const para = book.paragraphs[item.paragraphIndex];
    assert.ok(/^#{1,2}\s/.test(para), `TOC item must point to a heading paragraph, got: ${para}`);
    assert.ok(para.replace(/^#+\s+/, "") === item.title);
  }
});

test("mergeDocsIntoBook merges existing fragments and preserves paragraph offsets and page ranges", () => {
  const makeFrag = (id: string, title: string, start: number, end: number, created: string): DocumentItem => ({
    id,
    title,
    subtitle: `如何创立一家AI驱动的公司 · 第 ${start}–${end} 页`,
    author: "PDF 导入",
    kind: "article",
    status: "unread",
    bookmarked: false,
    tags: ["如何创立一家AI驱动的公司"],
    paragraphs: [`# ${title}`, `Content of ${title} paragraph A`, `Content of ${title} paragraph B`],
    createdAt: created,
    updatedAt: created,
  });
  const sources = [
    makeFrag("f2", "MVP stage", 9, 14, "2026-12-26T11:15:00.000Z"),
    makeFrag("f1", "Idea Stage", 5, 8, "2026-12-26T11:14:00.000Z"),
  ];
  const { book, removedDocIds, paraIndexMapByDocId } = mergeDocsIntoBook({
    sourceDocs: sources,
    title: "如何创立一家AI驱动的公司",
    tags: ["创业", "AI"],
    category: "创业商业",
    id: "doc-book-merged",
    nowIso: "2026-12-26T12:00:00.000Z",
  });

  assert.deepEqual(removedDocIds, ["f2", "f1"]);
  assert.equal(book.createdAt, "2026-12-26T11:14:00.000Z");
  assert.equal(book.meta?.contentType, "book");
  assert.deepEqual(book.tags, ["创业", "AI"]);
  const l1 = (book.meta?.chapters || []).filter((c) => c.level === 1);
  assert.deepEqual(
    l1.map((c) => [c.title, c.pageStart, c.pageEnd]),
    [
      ["Idea Stage", 5, 8],
      ["MVP stage", 9, 14],
    ]
  );
  // Old paragraph 0 (duplicate chapter H1) maps to new chapter H1; paragraphs 1 and 2 map to their exact text.
  assert.equal(book.paragraphs[paraIndexMapByDocId["f1"][0]], "# Idea Stage");
  assert.equal(book.paragraphs[paraIndexMapByDocId["f1"][1]], "Content of Idea Stage paragraph A");
  assert.equal(book.paragraphs[paraIndexMapByDocId["f1"][2]], "Content of Idea Stage paragraph B");
  assert.equal(book.paragraphs[paraIndexMapByDocId["f2"][2]], "Content of MVP stage paragraph B");
});

test("extractDocToc derives headings for markdown articles and skips duplicate top H1 title", () => {
  const toc = extractDocToc({
    title: "Harness engineering",
    paragraphs: [
      "# Harness engineering",
      "Intro paragraph",
      "## Context engineering",
      "Body",
      "## Feedback loops",
      "More body",
    ],
  });
  assert.equal(toc.length, 2);
  assert.equal(toc[0].title, "Context engineering");
  assert.equal(toc[0].paragraphIndex, 2);
  assert.equal(toc[1].paragraphIndex, 4);
});

test("getCleanCardSubtitle suppresses 本地文件 / PDF 导入 clutter", () => {
  const base: DocumentItem = {
    id: "d1",
    title: "Idea Stage",
    subtitle: "如何创立一家AI驱动的公司 · 第 5–8 页",
    author: "PDF 导入",
    kind: "article",
    status: "unread",
    bookmarked: false,
    tags: [],
    paragraphs: ["a"],
    createdAt: "2026-12-26T11:00:00.000Z",
    updatedAt: "2026-12-26T11:00:00.000Z",
  };
  assert.equal(getCleanCardSubtitle(base), "");
  assert.equal(
    getCleanCardSubtitle({ ...base, subtitle: "本地文件：foo.md · Long Name", author: "Ryan Lopopolo" }),
    "Ryan Lopopolo"
  );
});

test("extractDocToc replaces synthetic 15-page chunks with real chapter headings matched from printed TOC and body", () => {
  const paragraphs = [
    "# The Complete Sherlock Holmes（第 1–15 页）",
    "## 目录",
    "1. 封面",
    "2. 版权信息",
    "1. A Study in Scarlet",
    "2. The Science of Deduction",
    "3. The Lauriston Garden Mystery",
    "In the year 1878 I took my degree of Doctor of Medicine of the University of London and proceeded to Netley.",
    "1. A Study in Scarlet",
    "Long narrative paragraph of chapter one discussing Netley and the Fifth Northumberland Fusiliers.",
    "# The Complete Sherlock Holmes（第 16–30 页）",
    "2. The Science of Deduction",
    "Sherlock Holmes was not a difficult man to live with and his habits were regular.",
    "# The Complete Sherlock Holmes（第 31–45 页）",
    "3. The Lauriston Garden Mystery",
    "I confess that I was considerably startled by this fresh proof of the practical nature of my companion theories.",
  ];
  const toc = extractDocToc({
    title: "The Complete Sherlock Holmes",
    paragraphs,
    meta: {
      contentType: "book",
      chapters: [
        { title: "The Complete Sherlock Holmes（第 1–15 页）", level: 1, paragraphIndex: 0, pageStart: 1, pageEnd: 15 },
        { title: "目录", level: 2, paragraphIndex: 1 },
        { title: "The Complete Sherlock Holmes（第 16–30 页）", level: 1, paragraphIndex: 10, pageStart: 16, pageEnd: 30 },
        { title: "The Complete Sherlock Holmes（第 31–45 页）", level: 1, paragraphIndex: 13, pageStart: 31, pageEnd: 45 },
      ],
    },
  });
  assert.deepEqual(
    toc.map((t) => ({ title: t.title, idx: t.paragraphIndex, level: t.level })),
    [
      { title: "1. A Study in Scarlet", idx: 8, level: 1 },
      { title: "2. The Science of Deduction", idx: 11, level: 1 },
      { title: "3. The Lauriston Garden Mystery", idx: 14, level: 1 },
    ]
  );
});

test("detectTocOutline detects unnumbered ebook-style printed TOC pages by matching body titles", () => {
  const mkItem = (str: string, y: number) => ({
    str,
    x: 50,
    y,
    width: str.length * 6,
    height: 12,
    fontSize: 12,
    fontFamily: "serif",
    fontName: "F1",
    hasEOL: true,
  });
  const rawItemsByPage = [
    [
      mkItem("目录", 740),
      mkItem("1. 封面", 710),
      mkItem("1. A Study in Scarlet", 680),
      mkItem("2. The Science of Deduction", 650),
      mkItem("3. The Lauriston Garden Mystery", 620),
    ],
    [mkItem("A Study in Scarlet", 740), mkItem("Body of chapter 1...", 700)],
    [mkItem("The Science of Deduction", 740), mkItem("Body of chapter 2...", 700)],
    [mkItem("The Lauriston Garden Mystery", 740), mkItem("Body of chapter 3...", 700)],
  ];
  const richPages = [
    [{ kind: "heading" as const, level: 2 as const, text: "目录", page: 1 }],
    [{ kind: "title" as const, text: "1. A Study in Scarlet", page: 2 }],
    [{ kind: "title" as const, text: "2. The Science of Deduction", page: 3 }],
    [{ kind: "title" as const, text: "3. The Lauriston Garden Mystery", page: 4 }],
  ];
  const res = detectTocOutline(rawItemsByPage, richPages, 4);
  assert.deepEqual(res.tocPageNumbers, [1]);
  assert.deepEqual(res.outline, [
    { title: "1. A Study in Scarlet", pageNumber: 2 },
    { title: "2. The Science of Deduction", pageNumber: 3 },
    { title: "3. The Lauriston Garden Mystery", pageNumber: 4 },
  ]);
});

test("extractDocToc collapses adjacent Chinese translation headings immediately following English headings", () => {
  const toc = extractDocToc({
    title: "The Complete Sherlock Holmes",
    paragraphs: [
      "# 1. A Study in Scarlet",
      "## 猩红的研究",
      "### Part I Being a reprint from the reminiscences of JOHN H. WATSON, M.D.",
      "### 第一部分是约翰·H回忆录的重印本。",
      "### Mr. Sherlock Holmes",
      "### 福尔摩斯先生",
      "IN the year 1878 I took my degree of Doctor of Medicine.",
      "# 2. The Science of Deduction",
      "## 演绎科学",
      "Sherlock Holmes was not a difficult man to live with.",
    ],
    meta: {
      contentType: "book",
      chapters: [
        { title: "1. A Study in Scarlet", level: 1, paragraphIndex: 0, pageStart: 1 },
        { title: "猩红的研究", level: 2, paragraphIndex: 1 },
        { title: "Part I Being a reprint from the reminiscences of JOHN H. WATSON, M.D.", level: 2, paragraphIndex: 2 },
        { title: "第一部分是约翰·H回忆录的重印本。", level: 2, paragraphIndex: 3 },
        { title: "Mr. Sherlock Holmes", level: 2, paragraphIndex: 4 },
        { title: "福尔摩斯先生", level: 2, paragraphIndex: 5 },
        { title: "2. The Science of Deduction", level: 1, paragraphIndex: 7, pageStart: 12 },
        { title: "演绎科学", level: 2, paragraphIndex: 8 },
      ],
    },
  });
  assert.deepEqual(
    toc.map((t) => t.title),
    [
      "1. A Study in Scarlet",
      "Part I Being a reprint from the reminiscences of JOHN H. WATSON, M.D.",
      "Mr. Sherlock Holmes",
      "2. The Science of Deduction",
    ]
  );
});
