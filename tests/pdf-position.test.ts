import assert from "node:assert/strict";
import test from "node:test";
import { mapPdfText, sourcePage } from "../src/lib/pdf-position";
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
