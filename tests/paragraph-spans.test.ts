import assert from "node:assert/strict";
import test from "node:test";
import { resolveHighlightSpan } from "../src/lib/anchors";
import { buildParagraphSegments, normalizeMicroDragSelection } from "../src/lib/paragraph-spans";
import type { HighlightItem } from "../src/lib/types";

function makeHl(overrides: Partial<HighlightItem>): HighlightItem {
  return {
    id: overrides.id || "hl-1",
    documentId: "doc-1",
    type: overrides.type || "sentence",
    selectedText: overrides.selectedText || "",
    contextSentence: overrides.contextSentence || "",
    paragraphIndex: 0,
    startOffset: overrides.startOffset ?? 0,
    endOffset: overrides.endOffset ?? 0,
    createdAt: overrides.createdAt || "2026-12-27T00:00:00.000Z",
    ...overrides,
  };
}

test("resolveHighlightSpan respects word boundaries on fallback so short words never split longer words", () => {
  const para = "Over the past five months, our team has been running an experiment.";
  assert.deepEqual(
    resolveHighlightSpan(para, { startOffset: 0, endOffset: 0, selectedText: "ex" }),
    { start: 0, end: 0 }
  );
  assert.deepEqual(
    resolveHighlightSpan("My ex called about an experiment.", {
      startOffset: 0,
      endOffset: 0,
      selectedText: "ex",
    }),
    { start: 3, end: 5 }
  );
  assert.deepEqual(
    resolveHighlightSpan(para, { startOffset: 0, endOffset: 0, selectedText: "experiment" }),
    { start: 56, end: 66 }
  );
});

test("buildParagraphSegments nests saved vocab words inside colored sentences without punching holes", () => {
  const para = "Over the past five months, running an experiment.";
  const sent = makeHl({
    id: "hl-sent",
    type: "sentence",
    selectedText: "running an experiment",
    startOffset: 27,
    endOffset: 48,
    userNote: "key experiment",
  });
  const word = makeHl({
    id: "hl-word",
    type: "word",
    selectedText: "experiment",
    lemma: "experiment",
    startOffset: 38,
    endOffset: 48,
  });

  const segments = buildParagraphSegments(para, {
    sentenceHighlights: [sent],
    wordHighlights: [word],
    highlightMarks: { "hl-sent": { style: "highlight", color: "#ff9f0a" } },
    showMarks: true,
  });

  const sentSegs = segments.filter((s) => s.sentenceHighlight?.id === "hl-sent");
  assert.equal(sentSegs.length, 1, "sentence highlight stays one continuous outer span");
  assert.equal(sentSegs[0].mark?.color, "#ff9f0a");
  assert.equal(sentSegs[0].isEndOfNotedSentence, true);

  const expToken = sentSegs[0].tokens.find((t) => t.cleanWord === "experiment");
  assert.ok(expToken && expToken.isWord, "word inside colored sentence stays tappable");
  assert.equal(expToken.wordHighlight?.id, "hl-word", "vocab highlight nests inside sentence span");
  assert.equal(expToken.text, "experiment");
});

test("buildParagraphSegments does not split English words when inlineStyles fall mid-word", () => {
  const para = "running an experiment today";
  const segments = buildParagraphSegments(para, {
    sentenceHighlights: [],
    wordHighlights: [],
    inlineStyles: [{ start: 11, end: 13, bold: true }], // covers only "ex" inside "experiment"
    showMarks: true,
  });
  const words = segments.flatMap((s) => s.tokens).filter((t) => t.isWord);
  assert.deepEqual(
    words.map((w) => w.text),
    ["running", "an", "experiment", "today"]
  );
});

test("buildParagraphSegments strips literal '> ' quote prefix while preserving exact original paragraph offsets", () => {
  const para = "> Over the past five months";
  const hl = makeHl({
    id: "hl-past",
    type: "sentence",
    selectedText: "past",
    startOffset: 11,
    endOffset: 15,
  });
  const segments = buildParagraphSegments(para, {
    sentenceHighlights: [hl],
    wordHighlights: [],
    highlightMarks: { "hl-past": { style: "highlight", color: "#ff375f" } },
    stripQuotePrefix: true,
    showMarks: true,
  });
  const renderedText = segments.flatMap((s) => s.tokens).map((t) => t.text).join("");
  assert.equal(renderedText, "Over the past five months");
  const overToken = segments[0].tokens.find((t) => t.text === "Over");
  assert.equal(overToken?.start, 2);
  assert.equal(overToken?.end, 6);
  const pastSeg = segments.find((s) => s.sentenceHighlight?.id === "hl-past");
  assert.ok(pastSeg);
  assert.equal(pastSeg.start, 11);
  assert.equal(pastSeg.end, 15);
});

test("normalizeMicroDragSelection prevents accidental mid-word split on jitter drag", () => {
  const para = "running an experiment today";
  // Accidental drag of "ex" inside "experiment" -> snaps to full word "experiment"
  const jitter = normalizeMicroDragSelection(para, 11, 13);
  assert.equal(jitter.kind, "word");
  assert.equal(jitter.text, "experiment");
  assert.equal(jitter.startOffset, 11);
  assert.equal(jitter.endOffset, 21);

  // Deliberate standalone 2-letter word "an" -> stays "an"
  const standalone = normalizeMicroDragSelection(para, 8, 10);
  assert.equal(standalone.kind, "word");
  assert.equal(standalone.text, "an");

  // Multi-word drag -> range preserved
  const phrase = normalizeMicroDragSelection(para, 8, 21);
  assert.equal(phrase.kind, "range");
  assert.equal(phrase.text, "an experiment");

  // Single non-word punctuation -> ignore
  const punct = normalizeMicroDragSelection("Hello, world.", 5, 6);
  assert.equal(punct.kind, "ignore");
});
