import test from "node:test";
import assert from "node:assert/strict";
import { pageStarts, pageForParagraph } from "../src/lib/reader-pages";

test("long chapters split without changing any paragraph indexes", () => {
  const paragraphs = ["# One", ...Array(70).fill("text"), "# Two", "end"];
  const starts = pageStarts(paragraphs, true);
  assert.deepEqual(starts, [0, 32, 64, 71]);
  paragraphs.forEach((_, i) => {
    const page = pageForParagraph(starts, i);
    assert.ok(starts[page] <= i && i < (starts[page + 1] ?? paragraphs.length));
  });
  assert.equal(pageForParagraph(starts, 71), 3);
  assert.equal(pageForParagraph(starts, -1), 0);
});

test("bound long paragraphs, keep short articles and empty documents on one page", () => {
  assert.deepEqual(pageStarts(["a".repeat(9000), "b", "c".repeat(7900), "d".repeat(200)], true), [0, 1, 3]);
  assert.deepEqual(pageStarts(["a", "# heading", "b"], false), [0]);
  assert.deepEqual(pageStarts([], true), [0]);
});
