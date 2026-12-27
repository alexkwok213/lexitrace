import assert from "node:assert/strict";
import test from "node:test";
import {
  assembleRichChapterParagraphs,
  buildVisualLines,
  detectColumnGutter,
  detectTocOutline,
  estimateBodyFontSize,
  findIllustrationRegions,
  reconstructRichPageBlocks,
  splitPdfPagesIntoChapters,
  type PdfPageBlock,
  type PdfTextItem,
  type RichVisualLine,
} from "../src/lib/pdf-parser";
import { isImageParagraph } from "../src/lib/media-blocks";

function textItem(
  str: string,
  x: number,
  y: number,
  height = 9,
  fontFamily = "serif",
  charWidthRatio = 0.48
): PdfTextItem {
  return {
    str,
    x,
    y,
    height,
    width: str.length * height * charWidthRatio,
    fontFamily,
  };
}

test("two-column layout detects whitespace gutter and never interleaves left/right text", () => {
  const items: PdfTextItem[] = [];
  // Full justified lines (~326pt wide) on left (x=54) and right (x=408) columns of a 792x612 landscape page
  for (let i = 0; i < 8; i++) {
    const y = 480 - i * 14;
    const leftLine = textItem(
      i === 7 ? `LEFT_${i} alpha beta gamma delta ends here.` : `LEFT_${i} alpha beta gamma delta epsilon`,
      54,
      y,
      9
    );
    leftLine.width = 326;
    items.push(leftLine);
    const rightLine = textItem(`RIGHT_${i} kappa lambda mu nu xi omicron.`, 408, y, 9);
    rightLine.width = 326;
    items.push(rightLine);
  }
  // Bottom-edge page number should be stripped
  items.push(textItem("6", 735, 28, 7, "sans-serif"));

  const lines = buildVisualLines(items, 792, 612);
  assert.equal(lines.length, 16);
  assert.ok(!lines.some((l) => l.text === "6"));

  const gutter = detectColumnGutter(lines, 792, 9);
  assert.ok(gutter !== null && gutter > 335 && gutter < 405, `unexpected gutter: ${gutter}`);

  const blocks = reconstructRichPageBlocks({
    items,
    page: 6,
    pageWidth: 792,
    pageHeight: 612,
    bodySize: 9,
  });
  const out = assembleRichChapterParagraphs({ blocks, singleDoc: true });
  assert.ok(out.length >= 2);
  for (const p of out) {
    assert.ok(!(p.includes("LEFT_") && p.includes("RIGHT_")), `interleaved columns: ${p}`);
  }
  const firstLeft = out.findIndex((p) => p.includes("LEFT_0"));
  const lastLeft = out.reduce((acc, p, i) => (p.includes("LEFT_7") ? i : acc), -1);
  const firstRight = out.findIndex((p) => p.includes("RIGHT_0"));
  assert.ok(firstLeft >= 0 && lastLeft >= firstLeft && firstRight > lastLeft, `wrong column order: ${out.join("\n")}`);
});

test("paragraphs flow across columns and pages mid-sentence, and rejoin hyphenated words", () => {
  // Page 1 ends mid-sentence at a full-width line bottom; page 2 continues and then starts a new paragraph after a 28pt paragraph gap.
  const p1Items: PdfTextItem[] = [
    textItem("Founders in this archi-", 54, 480, 9),
    textItem("tectural discipline build durable products with clear", 54, 466, 9),
    textItem("boundaries and steady feedback from real customers who", 54, 452, 9),
  ];
  for (const it of p1Items) it.width = 326;
  const b1 = reconstructRichPageBlocks({ items: p1Items, page: 1, pageWidth: 792, pageHeight: 612, bodySize: 9 });

  const p2Items: PdfTextItem[] = [
    textItem("care deeply about reliable tools that solve real problems.", 54, 480, 9),
    textItem("Next topic begins here with a fresh paragraph on page two.", 54, 452, 9),
  ];
  const b2 = reconstructRichPageBlocks({ items: p2Items, page: 2, pageWidth: 792, pageHeight: 612, bodySize: 9 });

  const out = assembleRichChapterParagraphs({ blocks: [...b1, ...b2], singleDoc: true });
  assert.ok(out.some((p) => p.includes("architectural")), `hyphenation not joined: ${out.join("\n")}`);
  assert.equal(out.length, 2, `expected cross-page join into 1st paragraph and 2nd separate paragraph, got: ${out.join("\n---\n")}`);
  assert.ok(out[0].endsWith("care deeply about reliable tools that solve real problems."), `cross-page join wrong: ${out[0]}`);
  assert.equal(out[1], "Next topic begins here with a fresh paragraph on page two.");
});

test("13pt sans-serif headings become ## (in TOC) while 11pt become ### (out of TOC), and domains/sentences do not", () => {
  const items: PdfTextItem[] = [
    textItem("Chapter 2", 63, 544, 11, "sans-serif"),
    textItem("What it means to be a founder is changing", 54, 494, 30, "serif"),
    textItem("Founders used to be defined by what they could do in their craft.", 54, 440, 9, "serif"),
    textItem("Conversational intelligence and research", 54, 410, 11, "sans-serif"),
    textItem("Think of this as an on-call expert for every domain you work in.", 54, 384, 9, "serif"),
    textItem("Agentic coding", 54, 354, 13, "sans-serif"),
    textItem("Building software used to require a technical co-founder and time.", 54, 328, 9, "serif"),
    textItem("claude.ai", 54, 298, 11, "sans-serif"),
    textItem("This heading-sized line ends with a period and is not a heading.", 54, 268, 11, "sans-serif"),
    textItem("6", 735, 28, 7, "sans-serif"),
  ];
  const blocks = reconstructRichPageBlocks({ items, page: 6, pageWidth: 792, pageHeight: 612, bodySize: 9 });
  const badges = blocks.filter((b) => b.kind === "badge");
  assert.equal(badges.length, 1);
  assert.equal(badges[0].text, "Chapter 2");

  const out = assembleRichChapterParagraphs({ blocks, chapterTitle: "What it means to be a founder is changing", singleDoc: false });
  assert.ok(out.includes("### Conversational intelligence and research"), out.join("\n"));
  assert.ok(out.includes("## Agentic coding"), out.join("\n"));
  assert.ok(!out.some((p) => p.startsWith("# What it means to be a founder")), "chapter title duplicated in body");
  assert.ok(!out.some((p) => p.startsWith("#") && p.toLowerCase().includes("claude.ai")), "domain misclassified as heading");
  assert.ok(!out.some((p) => p.startsWith("#") && p.includes("ends with a period")), "sentence misclassified as heading");
  assert.ok(!out.some((p) => p.includes("Chapter 2") || p.trim() === "6"), "badge or page number leaked into body");
});

test("bullet lists merge indented continuation lines and keep separate bullets apart", () => {
  const items: PdfTextItem[] = [
    textItem("Conversational intelligence and research", 54, 440, 11, "sans-serif"),
    textItem("• Deep research: competitive analysis, market sizing and", 54, 410, 9),
    textItem("financial modeling for early teams", 63, 396, 9),
    textItem("• Document drafting: pitch decks and investor memos", 54, 370, 9),
    textItem("• Strategic thinking partner for founders", 54, 344, 9),
  ];
  const blocks = reconstructRichPageBlocks({ items, page: 6, pageWidth: 792, pageHeight: 612, bodySize: 9 });
  const out = assembleRichChapterParagraphs({ blocks, singleDoc: true });
  const bullets = out.filter((p) => p.startsWith("• "));
  assert.equal(bullets.length, 3, out.join("\n"));
  assert.ok(bullets[0].includes("financial modeling for early teams"));
});

test("illustration region finder ignores page backgrounds, pills, and text-covered boxes", () => {
  const items: PdfTextItem[] = [
    textItem("Chapter 1", 63, 544, 11, "sans-serif"),
    textItem("The startup lifecycle", 54, 494, 48, "serif"),
    textItem("Body paragraph words that sit at the bottom left of the page.", 54, 120, 9),
  ];
  const pageArea = 792 * 612;
  const pathBoxes = [
    [0, 0, 792, 612], // full-page colored background (100% of page)
    [54, 536, 114, 554], // chapter badge pill (height < 40)
    [420, 320, 740, 560], // real top-right artwork (~17% page area, no text overlap)
  ];
  // Suppress unused var warning for pageArea conceptually used via box sizes
  assert.ok(pageArea > 0);
  const regions = findIllustrationRegions(items, pathBoxes, 792, 612);
  assert.equal(regions.length, 1);
  assert.ok(regions[0].x0 >= 380 && regions[0].x1 <= 765);
  assert.ok(regions[0].y1 <= 590 && regions[0].y0 >= 290);

  // A large decorative frame drawn over body text should be rejected
  const textHeavy = [];
  for (let i = 0; i < 10; i++) {
    textHeavy.push(textItem(`Line ${i} with plenty of body text inside the rectangle area.`, 60, 380 - i * 14, 9));
  }
  const overlapRegions = findIllustrationRegions(textHeavy, [[40, 180, 400, 420]], 792, 612);
  assert.equal(overlapRegions.length, 0);
});

test("printed table of contents is verified against page display titles and excludes TOC page from front matter", () => {
  const rawItemsByPage: PdfTextItem[][] = [];
  const richPages: PdfPageBlock[][] = [];
  const tocEntries = [
    { title: "Idea stage", page: 3 },
    { title: "MVP stage", page: 5 },
    { title: "Launch stage", page: 8 },
    { title: "Scale stage", page: 11 },
  ];

  // Page 1 cover (title only, no prose), page 2 TOC, target pages have 30pt display title + 9pt prose
  rawItemsByPage.push([textItem("The Book", 54, 300, 48, "serif")]);
  richPages.push([{ kind: "title", text: "The Book", page: 1, level: 1 }]);

  const tocItems: PdfTextItem[] = [textItem("Contents", 54, 530, 30, "serif")];
  tocEntries.forEach((e, idx) => {
    const y = 460 - idx * 28;
    tocItems.push(textItem(e.title, 54, y, 12, "serif"));
    tocItems.push(textItem(String(e.page), 370, y, 12, "serif"));
  });
  tocItems.push(textItem("2", 735, 28, 7, "sans-serif"));
  rawItemsByPage.push(tocItems);
  const tocRichBlocks = reconstructRichPageBlocks({ items: tocItems, page: 2, pageWidth: 792, pageHeight: 612, bodySize: 12 });
  // Mirror pdf-client behavior: non-image blocks on verified TOC pages are marked skipInBody.
  for (const b of tocRichBlocks) {
    if (b.kind !== "image") b.skipInBody = true;
  }
  richPages.push(tocRichBlocks);

  for (let p = 3; p <= 12; p++) {
    const entry = tocEntries.find((e) => e.page === p);
    if (entry) {
      const items = [
        textItem("Chapter X", 63, 544, 11, "sans-serif"),
        textItem(entry.title, 54, 494, 30, "serif"),
        textItem(`Substantive prose for ${entry.title} explaining the stage goals clearly.`, 54, 440, 9),
      ];
      rawItemsByPage.push(items);
      richPages.push(reconstructRichPageBlocks({ items, page: p, pageWidth: 792, pageHeight: 612, bodySize: 9 }));
    } else {
      const items = [textItem(`Continuation text on page ${p} with enough words to be a real paragraph.`, 54, 440, 9)];
      rawItemsByPage.push(items);
      richPages.push(reconstructRichPageBlocks({ items, page: p, pageWidth: 792, pageHeight: 612, bodySize: 9 }));
    }
  }

  const toc = detectTocOutline(rawItemsByPage, richPages, 12);
  assert.deepEqual(toc.tocPageNumbers, [2]);
  assert.equal(toc.outline.length, 4);
  assert.deepEqual(toc.outline.map((o) => o.pageNumber), [3, 5, 8, 11]);

  const chapters = splitPdfPagesIntoChapters({
    bookTitle: "如何创立一家AI驱动的公司",
    pageParagraphs: rawItemsByPage.map((list) => list.map((i) => i.str)),
    richPages,
    outline: toc.outline,
    mode: "auto",
    chapterOnlyTitles: true,
    skipTrivialFrontMatter: true,
  });
  assert.equal(chapters.length, 4);
  assert.equal(chapters[0].title, "Idea stage");
  assert.equal(chapters[0].startPage, 3);
  assert.ok(!chapters.some((c) => c.title.includes("前言") || c.title.includes("Front Matter")));
});

test("rich chapter assembly embeds extracted illustration data URLs cleanly and skips missing ones", () => {
  const blocks: PdfPageBlock[] = [
    { kind: "badge", text: "Chapter 3", page: 8 },
    { kind: "title", text: "Idea Stage", page: 8, level: 1 },
    { kind: "image", text: "pdfimg:8:0", page: 8 },
    { kind: "paragraph", text: "Every startup founder starts from the same place.", page: 9, endsSentence: true, endsLineFilled: false },
    { kind: "image", text: "pdfimg:99:0", page: 99 },
  ];
  const url = "data:image/webp;base64,AAAA";
  const withImg = assembleRichChapterParagraphs({
    blocks,
    chapterTitle: "Idea stage",
    singleDoc: false,
    imageUrls: { "pdfimg:8:0": url },
  });
  assert.equal(withImg.length, 2);
  assert.ok(isImageParagraph(withImg[0]));
  assert.ok(withImg[0].includes(url));
  assert.equal(withImg[1], "Every startup founder starts from the same place.");

  const withoutImg = assembleRichChapterParagraphs({ blocks, chapterTitle: "Idea stage", singleDoc: false });
  assert.deepEqual(withoutImg, ["Every startup founder starts from the same place."]);
});

test("estimateBodyFontSize uses character-weighted median so display titles do not skew body size", () => {
  const makeLines = (h: number, texts: string[]): RichVisualLine[] =>
    texts.map((t, i) => ({ y: 500 - i * (h + 4), height: h, text: t, x0: 50, x1: 50 + t.length * 4, fontFamily: "serif" }));
  const pages: RichVisualLine[][] = [
    [...makeLines(48, ["HUGE DISPLAY COVER TITLE", "SECOND HUGE TITLE"]), ...makeLines(9, Array.from({ length: 30 }, (_, i) => `Normal body sentence number ${i} with plenty of characters in it.`))],
  ];
  assert.equal(estimateBodyFontSize(pages), 9);
});

test("page background does not swallow an inset illustration", () => {
  const regions = findIllustrationRegions([textItem("Chapter", 57, 396, 13)],
    [[57, 51, 539, 791], [190, 421, 406, 755]], 595, 842);
  assert.equal(regions.length, 1);
  assert.ok(regions[0].x0 > 150);
});

test("font switches inside ligatures and Chinese words do not create spaces", () => {
  const items = ["other o", "ffi", "cers", " 福尔摩斯先", "⽣"].map((str, i) =>
    ({ ...textItem(str, [0, 35, 50, 70, 100][i], 200, 10), width: str.length * 5 }));
  assert.equal(buildVisualLines(items, 500, 600)[0].text, "other officers 福尔摩斯先生");
});

test("bilingual headings, initial and translated subtitle precede distinct body text", () => {
  const items = [
    textItem("Part I The notes of JOHN H.", 57, 640, 16, "sans-serif"),
    textItem("WATSON, M.D.", 57, 618, 16, "sans-serif"),
    textItem("第一部分", 57, 580, 16, "monospace"),
    textItem("Mr. Sherlock Holmes", 57, 540, 13, "sans-serif"),
    textItem("福尔摩斯先生", 57, 510, 13, "monospace"),
    textItem("IN the year 1878 I took my degree.", 57, 479, 11, "sans-serif"),
  ];
  const blocks = reconstructRichPageBlocks({ items, page: 1, pageWidth: 595, pageHeight: 842, bodySize: 11 });
  const out = assembleRichChapterParagraphs({ blocks, singleDoc: true });
  assert.deepEqual(out, ["## Part I The notes of JOHN H. WATSON, M.D.", "## 第一部分",
    "### Mr. Sherlock Holmes", "### 福尔摩斯先生", "IN the year 1878 I took my degree."]);
});

test("body-sized Chinese subtitle or short Chinese line never merges into following English body paragraph", () => {
  const items = [
    textItem("Mr. Sherlock Holmes", 57, 540, 13, "sans-serif"),
    textItem("福尔摩斯先生", 57, 518, 11, "serif"),
    textItem("IN the year 1878 I took my degree of Doctor of Medicine of the University of London.", 57, 502, 11, "serif"),
    textItem("Having completed my studies there, I was duly attached to the Fifth Fusiliers.", 57, 486, 11, "serif"),
    textItem("1878年，我获得了伦敦大学医学博士学位。", 57, 470, 11, "serif"),
  ];
  const blocks = reconstructRichPageBlocks({ items, page: 1, pageWidth: 595, pageHeight: 842, bodySize: 11 });
  const out = assembleRichChapterParagraphs({ blocks, singleDoc: true });
  assert.deepEqual(out, [
    "### Mr. Sherlock Holmes",
    "福尔摩斯先生",
    "IN the year 1878 I took my degree of Doctor of Medicine of the University of London. Having completed my studies there, I was duly attached to the Fifth Fusiliers.",
    "1878年，我获得了伦敦大学医学博士学位。",
  ]);
});

test("collapses spurious single spaces between CJK characters and around CJK punctuation or ligature gaps", () => {
  const items = [
    { ...textItem("福尔摩斯先 生", 50, 200, 11), width: 66 },
    { ...textItem("在印度，", 50, 180, 11), width: 44 },
    { ...textItem("在我加 入 之前", 96, 180, 11), width: 70 },
    { ...textItem("other o", 50, 160, 11), width: 34 },
    { ...textItem("\ufb03", 85.8, 160, 11), width: 9 },
    { ...textItem("cers", 96.4, 160, 11), width: 20 },
  ];
  const lines = buildVisualLines(items, 500, 600);
  assert.equal(lines[0].text, "福尔摩斯先生");
  assert.equal(lines[1].text, "在印度，在我加入之前");
  assert.equal(lines[2].text, "other officers");
});
