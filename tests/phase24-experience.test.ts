import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { checkClozeAnswer } from "../src/lib/knowledge-links";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 24: ReviewView dictation mode reuses checkClozeAnswer accurately", () => {
  assert.equal(checkClozeAnswer("ephemeral", "ephemeral", "ephemeral", "ephemeral"), "exact");
  assert.equal(checkClozeAnswer("EPHEMERAL", "ephemeral", "ephemeral", "ephemeral"), "exact");
  assert.equal(checkClozeAnswer("ephemerol", "ephemeral", "ephemeral", "ephemeral"), "close");
  assert.equal(checkClozeAnswer("completely", "ephemeral", "ephemeral", "ephemeral"), "wrong");

  const src = readSrc("src/components/ReviewView.tsx");
  assert.ok(src.includes('"dictation"'), "supports dictation studyStyle");
  assert.ok(src.includes("听音拼写"), "renders dictation front badge");
  assert.ok(src.includes("慢速 0.7x"), "provides slow playback button");
  assert.ok(src.includes("听音输入拼写"), "provides spelling input form");
});

test("Phase 24: VocabView supports keyboard navigation, batch operations, and Oxford sense pinning", () => {
  const src = readSrc("src/components/VocabView.tsx");
  assert.ok(src.includes("batchMode") && src.includes("handleBatchStatus") && src.includes("handleBatchDelete"), "supports batch mode with status & delete");
  assert.ok(src.includes('key === "ArrowDown"') && src.includes('key === "ArrowUp"'), "supports arrow key navigation");
  assert.ok(src.includes('key === "m" || key === "M"'), "supports M mastery toggle shortcut");
  assert.ok(src.includes('key === "b" || key === "B"'), "supports B bookmark shortcut");
  assert.ok(src.includes("onPickSenseMeaning"), "wires 1-click Oxford sense meaning pinning");
  assert.ok(src.includes("onSpeakText"), "wires fallback TTS for Oxford examples");
});

test("Phase 24: OxfordEntryPanel supports 1-click sense pinning and fallback example TTS", () => {
  const src = readSrc("src/components/OxfordEntryPanel.tsx");
  assert.ok(src.includes("onPickSenseMeaning?: (meaning: string) => void"), "declares onPickSenseMeaning prop");
  assert.ok(src.includes("设为释义"), "renders sense pin action");
  assert.ok(src.includes("onSpeakText?: (text: string) => void"), "declares onSpeakText fallback prop");
  assert.ok(src.includes("系统朗读例句"), "renders fallback example TTS button");
});

test("Phase 24: SentencesView supports color/note filtering and stoppable audio playback", () => {
  const src = readSrc("src/components/SentencesView.tsx");
  assert.ok(src.includes("colorFilter") && src.includes("notesOnly"), "supports color and notesOnly filters");
  assert.ok(src.includes("全部颜色") && src.includes("有批注"), "renders filter pills");
  assert.ok(src.includes("toggleSpeak") && src.includes("playingId"), "supports start/stop sentence playback");
});
