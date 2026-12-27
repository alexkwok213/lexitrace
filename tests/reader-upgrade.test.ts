import test from "node:test";
import assert from "node:assert/strict";
import { createSeedState } from "../src/lib/store";
import { cleanRevisions, reviseText, undoThrough } from "../src/lib/reader-edits";
import { sanitizeDocumentMeta } from "../src/lib/doc-meta";
import { cloudDelta } from "../src/lib/cloud-delta";
import { readableIndex, speechLanguage, speechParts, voiceFor } from "../src/lib/reader-speech";
import { mergeHighlightMarksRecord } from "../src/lib/highlight-marks";
import {
  INITIAL_RIGHT_PANEL_TAB,
  reduceRightPanelTab,
  toggleDesktopReaderLeftTab,
} from "../src/lib/reader-panel";

function fixture() {
  const base = createSeedState();
  const doc = { ...base.documents[0], paragraphs: ["one one book"],
    meta: { inlineStyles: { 0: [{ start: 8, end: 12, bold: true }] } } };
  base.documents = [doc];
  base.highlights = [{ id: "note", type: "sentence", documentId: doc.id, selectedText: "book",
    contextSentence: doc.paragraphs[0], paragraphIndex: 0, startOffset: 8, endOffset: 12,
    userNote: "评论", createdAt: doc.createdAt }];
  return base;
}
const change = { index: 0, start: 4, before: "one", after: "second" };

test("edit the correct occurrence and sync shifted comments, styles and history", () => {
  const base = fixture();
  const next = reviseText(base, base.documents[0], [change], false);
  const delta = cloudDelta(base, next);
  assert.equal(delta.documents[0].paragraphs[0], "one second book");
  assert.equal(delta.highlights[0].startOffset, 11);
  assert.equal(delta.highlights[0].userNote, "评论");
  const meta = sanitizeDocumentMeta(JSON.parse(JSON.stringify(delta.documents[0].meta)));
  assert.equal(meta.inlineStyles?.[0][0].start, 11);
  assert.deepEqual(meta.revisions?.[0].changes, [change]);
  assert.equal(base.highlights[0].startOffset, 8);
});

test("restore through multiple edits and undo the restore", () => {
  const base = fixture();
  const first = reviseText(base, base.documents[0], [change], false);
  const next = reviseText(first, first.documents[0], [{ ...change, before: "second", after: "last" }], false);
  const restore = (state: typeof base, i: number) => reviseText(state, state.documents[0],
    undoThrough(state.documents[0].meta!.revisions!, i), true);
  const original = restore(next, 1);
  assert.deepEqual(original.documents[0].paragraphs, base.documents[0].paragraphs);
  assert.deepEqual(original.highlights, base.highlights);
  assert.deepEqual(restore(original, 0).documents[0].paragraphs, next.documents[0].paragraphs);
});

test("stale and partially overlapping edits fail atomically, history is bounded", () => {
  const base = fixture();
  assert.equal(reviseText(base, base.documents[0], [change, change], false), base);
  assert.equal(reviseText(base, base.documents[0], [{ ...change, before: "one bo" }], false), base);
  assert.equal(cleanRevisions(Array(60).fill({ at: new Date().toISOString(), changes: [change] }))?.length, 50);
});

test("mixed language narration, long chunks and preferred local voices", () => {
  assert.deepEqual(speechParts("中文阅读。 A good book.").map(speechLanguage), ["zh-CN", "en-US"]);
  const text = "文".repeat(179) + "📖".repeat(150);
  const parts = speechParts(text);
  assert.ok(parts.every(p => p.length <= 180 && !/[\uD800-\uDBFF]$/.test(p)));
  assert.equal(parts.join(""), text);
  const voices = ["Eddy", "Tingting", "Enhanced"].map(name =>
    ({ name, lang: "zh-CN", localService: true, voiceURI: name } as SpeechSynthesisVoice));
  assert.equal(voiceFor(voices, "zh-CN", "")?.name, "Enhanced");
  assert.equal(voiceFor(voices, "zh-CN", "Tingting")?.name, "Tingting");
});

test("skip non-text blocks in either direction and stop at the ends", () => {
  const paragraphs = ["First.", "[图片]\nhttps://example.org/a", " ", "[表格]\nA", "[代码块]\nlet x", "Last."];
  assert.equal(readableIndex(paragraphs, 1, 1), 5);
  assert.equal(readableIndex(paragraphs, 4, -1), 0);
  assert.equal(readableIndex(paragraphs, -1, -1), -1);
  assert.equal(readableIndex(paragraphs, 6, 1), -1);
});

test("mergeHighlightMarksRecord preserves existing color when mark is undefined, clears on null, and updates on mark", () => {
  const existing = { "hl-1": { style: "highlight" as const, color: "#ff375f" } };
  const preserved = mergeHighlightMarksRecord(existing, "hl-1", undefined);
  assert.equal(preserved.changed, false);
  assert.deepEqual(preserved.nextMarks, existing);

  const updated = mergeHighlightMarksRecord(existing, "hl-1", { style: "wavy", color: "#0A84FF" });
  assert.equal(updated.changed, true);
  assert.deepEqual(updated.nextMarks, { "hl-1": { style: "wavy", color: "#0a84ff" } });

  const cleared = mergeHighlightMarksRecord(existing, "hl-1", null);
  assert.equal(cleared.changed, true);
  assert.equal(cleared.nextMarks, undefined);

  const noopClear = mergeHighlightMarksRecord(undefined, "hl-2", null);
  assert.equal(noopClear.changed, false);
  assert.equal(noopClear.nextMarks, undefined);
});

test("right sidebar defaults to companion when no text is selected, switches to lookup on select, and returns on clear", () => {
  assert.equal(INITIAL_RIGHT_PANEL_TAB, "companion");

  // Selecting text/word switches to lookup
  let tab = reduceRightPanelTab(INITIAL_RIGHT_PANEL_TAB, { type: "select" });
  assert.equal(tab, "lookup");

  // Manual toggle to companion while selected, and back to lookup
  tab = reduceRightPanelTab(tab, { type: "switch-tab", tab: "companion" });
  assert.equal(tab, "companion");
  tab = reduceRightPanelTab(tab, { type: "switch-tab", tab: "lookup" });
  assert.equal(tab, "lookup");

  // Asking AI switches to companion
  tab = reduceRightPanelTab(tab, { type: "ask-ai" });
  assert.equal(tab, "companion");

  // Clearing selection always returns to companion
  tab = reduceRightPanelTab("lookup", { type: "clear" });
  assert.equal(tab, "companion");

  // Opening sidebar with no selection ensures companion; with selection preserves current tab
  assert.equal(reduceRightPanelTab("lookup", { type: "open-sidebar", hasSelection: false }), "companion");
  assert.equal(reduceRightPanelTab("lookup", { type: "open-sidebar", hasSelection: true }), "lookup");
  assert.equal(reduceRightPanelTab("companion", { type: "open-sidebar", hasSelection: true }), "companion");
});

test("unified desktop left sidebar toggles between nav, toc, marks and collapsed without duplicating panels", () => {
  // Open on nav -> click toc -> stays open and switches to toc
  let state = toggleDesktopReaderLeftTab({ collapsed: false, tab: "nav" }, "toc");
  assert.deepEqual(state, { collapsed: false, tab: "toc" });

  // Open on toc -> click marks -> stays open and switches to marks
  state = toggleDesktopReaderLeftTab(state, "marks");
  assert.deepEqual(state, { collapsed: false, tab: "marks" });

  // Open on marks -> click marks again -> collapses sidebar
  state = toggleDesktopReaderLeftTab(state, "marks");
  assert.deepEqual(state, { collapsed: true, tab: "marks" });

  // Collapsed -> click toc -> expands sidebar directly on toc
  state = toggleDesktopReaderLeftTab(state, "toc");
  assert.deepEqual(state, { collapsed: false, tab: "toc" });
});
