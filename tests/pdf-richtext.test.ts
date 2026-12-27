import test from "node:test";
import assert from "node:assert/strict";
import type { PdfTextItem } from "../src/lib/pdf-parser";
import {
  buildVisualLines,
  estimateBodyFontSize,
  findIllustrationRegions,
  joinPartsWithRuns,
  reconstructRichPageBlocks,
  assembleRichChapterParagraphs,
  detectTableRegions,
  isOrderedListStart,
} from "../src/lib/pdf-parser";
import { buildFontRoleMap } from "../src/lib/pdf-client";
import { buildBookFromChapterDrafts, sanitizeDocumentMeta } from "../src/lib/doc-meta";
import type { PdfParagraphExtra } from "../src/lib/types";

function item(str: string, x: number, y: number, height = 9, fontFamily = "serif", fontName = "fReg", extra?: Partial<PdfTextItem>): PdfTextItem {
  return { str, x, y, height, fontFamily, fontName, width: str.length * height * 0.45, hasEOL: false, ...extra };
}

test("buildFontRoleMap separates body, bold, italic and bold-italic dynamically without hardcoded names", () => {
  const roles = buildFontRoleMap([
    { fontName: "reg", fontFamily: "serif", charCount: 5000, letterRatio: 0.452, slope: 0.044, ink: 7400 },
    { fontName: "b", fontFamily: "serif", charCount: 300, letterRatio: 0.49, slope: 0.027, ink: 11200 },
    { fontName: "i", fontFamily: "serif", charCount: 200, letterRatio: 0.45, slope: -0.139, ink: 7090 },
    { fontName: "bi", fontFamily: "serif", charCount: 80, letterRatio: 0.5, slope: -0.152, ink: 10600 },
    { fontName: "sans", fontFamily: "sans-serif", charCount: 1500, letterRatio: 0.48, slope: 0, ink: 8500 },
  ]);
  assert.deepEqual(roles.reg, { bold: false, italic: false });
  assert.deepEqual(roles.b, { bold: true, italic: false });
  assert.deepEqual(roles.i, { bold: false, italic: true });
  assert.deepEqual(roles.bi, { bold: true, italic: true });
  assert.equal(roles.sans.italic, false);
});

test("joinPartsWithRuns keeps exact plain text offsets across hyphenation, whitespace collapse and joins", () => {
  const r = joinPartsWithRuns([
    { text: "  The architec-", runs: [{ start: 6, end: 14, bold: true }] },
    { text: "tural   ", runs: [{ start: 0, end: 5, bold: true }] },
    { text: "design  ", runs: [{ start: 0, end: 6, italic: true }] },
    { text: "matters.", runs: [{ start: 0, end: 8, bold: true, italic: true }] },
  ]);
  assert.equal(r.text, "The architectural design matters.");
  const reconstructed = r.runs.map((sp) => r.text.slice(sp.start, sp.end));
  assert.ok(reconstructed.includes("architectural"), JSON.stringify(r.runs));
  assert.ok(reconstructed.includes("design"));
  assert.ok(reconstructed.includes("matters."));
});

test("inline style runs survive line merging and preserve plain paragraph text (no marker pollution)", () => {
  const items: PdfTextItem[] = [
    item("Agents can execute multi-step tasks without constant supervision.", 54, 500, 9, "serif", "fReg"),
  ];
  // Inject a bold span over "multi-step" inside a text item split
  const items2: PdfTextItem[] = [
    item("Agents can execute ", 54, 500, 9, "serif", "fReg"),
    item("multi-step", 54 + 17 * 4, 500, 9, "serif", "fBold"),
    item(" tasks without", 54 + 17 * 4 + 10 * 4, 500, 9, "serif", "fReg"),
    item(" constant supervision.", 54, 488, 9, "serif", "fReg"),
  ];
  items2[1].bold = true;
  const blocks = reconstructRichPageBlocks({ items: items2, page: 1, pageWidth: 792, pageHeight: 612, bodySize: 9 });
  const out = assembleRichChapterParagraphs({ blocks, singleDoc: true });
  assert.equal(out.length, 1);
  assert.ok(!out[0].includes("**") && !out[0].includes("> "));
  void items;
});

test("detectTableRegions reconstructs 3-column table with wrapped cells and never swallows following prose", () => {
  const items: PdfTextItem[] = [];
  // Table header y=540, x=428 / 546 / 632 (body font 9, table 8pt sans)
  const rows: Array<[number, string, string, string]> = [
    [540, "If the task is...", "Reach for", "Why"],
    [512, "A question, a rewrite,", "Chat", "Fast, conversational,"],
    [499, "a quick brainstorm", "", "no setup"],
    [473, "Research, analysis, or", "Claude Cowork", "Folder access,"],
    [460, "a finished document", "", "connectors, skills,"],
    [447, "built from your files", "", "scheduled runs"],
    [434, "and systems", "", ""],
    [410, "Writing, testing, or", "Claude Code", "Codebase access,"],
    [397, "shipping software", "", "diffs, git, dev"],
    [384, "", "", "environments"],
  ];
  for (const [y, c0, c1, c2] of rows) {
    if (c0) items.push(item(c0, 428, y, 8, "sans-serif", "tCell"));
    if (c1) items.push(item(c1, 546, y, 8, "sans-serif", "tBold"));
    if (c2) items.push(item(c2, 632, y, 8, "sans-serif", "tCell"));
  }
  // Prose below table in right column (crosses colXs 546 and 632)
  items.push(item("The three share the same Claude underneath; what changes is the", 420, 350, 9, "serif"));
  items.push(item("workspace around it.", 420, 337, 9, "serif"));
  // Left column prose so bodySize and column detection behave naturally
  for (let k = 0; k < 12; k++) {
    items.push(item("Regular body paragraph line about startups and research methods.", 54, 540 - k * 14, 9, "serif"));
  }

  const w = 792, h = 612;
  const illustrations = findIllustrationRegions(items, [], w, h);
  const blocks = reconstructRichPageBlocks({ items, page: 11, pageWidth: w, pageHeight: h, bodySize: 9, illustrations });
  const tblBlocks = blocks.filter((b) => b.kind === "table");
  assert.equal(tblBlocks.length, 1, JSON.stringify(blocks.map((b) => [b.kind, b.text])));
  const tbl = tblBlocks[0].tableData!;
  assert.deepEqual(tbl.headers, ["If the task is...", "Reach for", "Why"]);
  assert.equal(tbl.rows.length, 3);
  assert.deepEqual(tbl.rows[0], ["A question, a rewrite, a quick brainstorm", "Chat", "Fast, conversational, no setup"]);
  assert.equal(tbl.rows[1][1], "Claude Cowork");
  assert.ok(tbl.rows[1][0].includes("and systems"));
  assert.ok(tbl.rows[1][2].includes("scheduled runs"));
  assert.equal(tbl.rows[2][1], "Claude Code");
  // Prose after table is preserved as a paragraph, not eaten by the table
  const proseText = blocks.filter((b) => b.kind === "paragraph").map((b) => b.text).join(" ");
  assert.ok(proseText.includes("The three share the same Claude underneath"), proseText);
});

test("numbered list items 1. 2. 3. stay separate with hanging-indent continuation", () => {
  const items: PdfTextItem[] = [
    item("You are ready when you can answer yes to these:", 54, 500, 9),
    item("1. First reason why the problem matters a great deal", 54, 480, 9),
    item("to your target customers and their daily workflows.", 68, 467, 9),
    item("2. Second reason about market timing and team fit", 54, 447, 9),
    item("3. Third reason about sustainable distribution channels.", 54, 428, 9),
  ];
  assert.equal(isOrderedListStart("1. First reason"), true);
  assert.equal(isOrderedListStart("2026. A great year"), false);
  const blocks = reconstructRichPageBlocks({ items, page: 3, pageWidth: 792, pageHeight: 612, bodySize: 9 });
  const numbered = blocks.filter((b) => /^\d\.\s/.test(b.text));
  assert.equal(numbered.length, 3, JSON.stringify(blocks.map((b) => b.text)));
  assert.ok(numbered[0].text.includes("daily workflows."));
  assert.ok(numbered[1].text.startsWith("2. "));
  assert.ok(numbered[2].text.startsWith("3. "));
});

test("buildBookFromChapterDrafts + sanitizeDocumentMeta preserve aligned inlineStyles, cards and tables indices", () => {
  const extra0: PdfParagraphExtra = { runs: [{ start: 0, end: 5, bold: true }] };
  const extra1: PdfParagraphExtra = { card: true, runs: [{ start: 0, end: 4, italic: true }] };
  const extra2: PdfParagraphExtra = { table: { headers: ["A", "B"], rows: [["1", "2"]] } };
  const book = buildBookFromChapterDrafts({
    bookTitle: "测试书",
    category: "创业商业",
    chapters: [
      { title: "第一章", startPage: 1, endPage: 2, paragraphs: ["Hello world", "## 子节", "Card text"], paragraphExtras: [extra0, undefined, extra1] },
      { title: "第二章", startPage: 3, endPage: 4, paragraphs: ["[表格]\nA | B"], paragraphExtras: [extra2] },
    ],
  });
  const clean = sanitizeDocumentMeta(book.meta);
  assert.ok(clean.inlineStyles && clean.cards && clean.tables, "new meta fields must survive sanitizeDocumentMeta");
  const pWithBold = Object.keys(clean.inlineStyles!).map(Number).find((k) => clean.inlineStyles![k].some((r) => r.bold));
  assert.equal(clean.inlineStyles![pWithBold!][0].start, 0);
  assert.equal(book.paragraphs[pWithBold!].slice(0, 5), "Hello");
  const cardIdx = Object.keys(clean.cards!).map(Number)[0];
  assert.ok(book.paragraphs[cardIdx].includes("Card"));
  const tblIdx = Object.keys(clean.tables!).map(Number)[0];
  assert.deepEqual(clean.tables![tblIdx].headers, ["A", "B"]);
  assert.ok(book.paragraphs[tblIdx].startsWith("[表格]"));
});
