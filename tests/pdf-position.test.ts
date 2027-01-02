import assert from "node:assert/strict";
import test from "node:test";
import { pdfReadingKey, isGuideParagraph, mapPdfText, sourcePage } from "../src/lib/pdf-position";
import type { DocumentItem } from "../src/lib/types";

test("PDF text layer shares paragraph offsets across font runs and translations", () => {
  const doc = { paragraphs: ["### 福尔摩斯先生", "Many officers arrived.", "后文"], meta: { pdfPages: [7, 7, 8] } } as DocumentItem;
  const text = "福尔摩斯先⽣Manyofficersarrived.";
  const points = mapPdfText(doc, 7, text);
  assert.equal(sourcePage(doc, 1), 7);
  assert.deepEqual(points[5], { index: 0, offset: 9 });
  assert.deepEqual(points[text.indexOf("officers")], { index: 1, offset: 5 });
  assert.deepEqual(mapPdfText(doc, 8, "Many officers arrived."), []);
});

test("a paragraph continued from a previous page retains its offsets", () => {
  const doc = { paragraphs: ["start here and continue onto the next page.", "end"], meta: { pdfPages: [1,2] } } as DocumentItem;
  const text = "continue onto the next page.end";
  assert.deepEqual(mapPdfText(doc, 2, text)[0], { index: 0, offset: 15 });
});

test("original and legacy PDF imports share the same preference rules, isolated by account and document", () => {
  const book = { id: "doc-book-old" } as DocumentItem;
  const paper = { id: "doc-pdf-42" } as DocumentItem;
  assert.ok(pdfReadingKey("guest", book));
  assert.ok(pdfReadingKey("guest", paper));
  assert.notEqual(pdfReadingKey("guest", book), pdfReadingKey("alice", book));
  assert.notEqual(pdfReadingKey("guest", book), pdfReadingKey("guest", paper));
  assert.equal(pdfReadingKey("guest", { id: "article" } as DocumentItem), "");
  assert.ok(pdfReadingKey("guest", { id: "old", meta: { pdfPages: [1] } } as DocumentItem));
});

test("paragraph guide skips author blocks and headings", () => {
  assert.ok(isGuideParagraph("The dominant sequence transduction models"));
  assert.ok(!isGuideParagraph("### 1 Introduction"));
  assert.ok(!isGuideParagraph("Attention(Q, K, V) = softmax(√)V (1)"));
  assert.ok(!isGuideParagraph("Author One author@example.com"));
});

test("PDF selection resumes after a formula, line-end hyphen or displaced symbols", () => {
  const para = "The attention mechanism combines key dk and values to produce the output.";
  const doc = { paragraphs: [para], meta: { pdfPages: [4] } } as DocumentItem;
  const raw = "The atten-tion mechanism combines key √dk and values to produce the output.";
  const pos = mapPdfText(doc, 4, raw);
  for (const word of ["mechanism", "values", "output"]) {
    assert.deepEqual(pos[raw.indexOf(word)], { index: 0, offset: para.indexOf(word) });
  }
  assert.equal(pos[raw.indexOf("√")], undefined);
});

test("PDF pages keep both sides of a split paragraph without matching unrelated text", () => {
  const doc = { paragraphs: ["A title", "The previous page ends here and the next one starts here.", "End."], meta: {pdfPages:[1,1,2]} } as DocumentItem;
  const raw = "Running headerand the next one starts here.End.";
  assert.deepEqual(mapPdfText(doc,2,raw)[raw.indexOf("starts")],{ index:1,offset:doc.paragraphs[1].indexOf("starts") });
  assert.deepEqual(mapPdfText(doc,2,"Completely unrelated content"),[]);
});

test("displaced footer text cannot consume another paragraph's lookup positions", () => {
  const doc = { paragraphs: ["Printed notice and publisher information", "An important sentence in the body."], meta: { pdfPages: [1, 1] } } as DocumentItem;
  const raw = "Printed notice An important sentence in the body. and publisher information";
  const points = mapPdfText(doc, 1, raw);
  assert.deepEqual(points[raw.indexOf("important")], { index: 1, offset: 3 });
  assert.deepEqual(points[raw.indexOf("publisher")], { index: 0, offset: 19 });
});
