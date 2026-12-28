import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 40: app icon uses unified monochrome graphite emblem & globals.css adds reduced-motion-safe modal transitions", () => {
  const icon = read("src/app/icon.svg");
  const css = read("src/app/globals.css");

  assert.ok(!icon.includes("#0071E3"), "icon.svg should use monochrome graphite instead of bright blue background");
  assert.ok(icon.includes("#2c2c2e") && icon.includes("#141416"), "icon.svg should use subtle graphite ink gradient");
  assert.ok(css.includes("@keyframes appleModalIn"), "globals.css should define modal entrance micro-motion");
  assert.ok(css.includes("@keyframes applePopoverIn"), "globals.css should define popover entrance micro-motion");
  assert.ok(css.includes("prefers-reduced-motion: reduce"), "globals.css should respect prefers-reduced-motion");
});

test("Phase 40: ConceptsNotesView, StudyHistoryView & SentencesView eliminate remaining color clutter", () => {
  const notes = read("src/components/ConceptsNotesView.tsx");
  const history = read("src/components/StudyHistoryView.tsx");
  const sentences = read("src/components/SentencesView.tsx");

  assert.ok(!notes.includes("border-emerald-500"), "ConceptsNotesView should use monochrome graphite for activated expressions");
  assert.ok(notes.includes('border-[#1d1d1f] bg-[#1d1d1f] text-white'), "ConceptsNotesView activated expression chips should use graphite ink");
  assert.ok(history.includes("font-serif-reading italic text-[12.5px] text-[#6e6e73]"), "StudyHistoryView POS should use editorial italic serif");
  assert.ok(history.includes('h-full bg-[#1d1d1f] rounded-full'), "StudyHistoryView progress bar should use graphite ink");
  assert.ok(!sentences.includes('bg-[#0071E3]/[0.08] text-[#0071E3] hover:bg-[#0071E3]/15'), "SentencesView linked vocab chips should be calm monochrome at rest");
});
