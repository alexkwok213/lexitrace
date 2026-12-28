import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd());

test("Phase 51 & 52: ReaderView footer pagination, dark-safe done button, mastery progress bar & monochrome discourse tags", () => {
  const reader = fs.readFileSync(path.join(ROOT, "src/components/ReaderView.tsx"), "utf8");
  assert.match(reader, /共同词汇：/, "Related docs render clean dot-separated shared words");
  assert.match(reader, /const masteryPct =/, "Mastery loop includes crisp monochrome progress bar");
  assert.match(reader, /bg-\[#64D2FF\]\/16 text-\[#64D2FF\]/, "Done button has dark-surface high-contrast accent");
  assert.match(reader, /md:grid md:grid-cols-2 md:gap-8 md:items-start/, "Bilingual split uses balanced 32px column rhythm");

  const block = fs.readFileSync(path.join(ROOT, "src/components/GuideAnnotationBlock.tsx"), "utf8");
  const discourseStart = block.indexOf("const DISCOURSE_BADGE_LIGHT");
  const discourseEnd = block.indexOf("export function GuideAnnotationBlock");
  assert.ok(discourseStart > 0 && discourseEnd > discourseStart, "Found DISCOURSE_BADGE maps");
  const discourseSection = block.slice(discourseStart, discourseEnd);
  assert.doesNotMatch(discourseSection, /bg-\[#ff3b30\]\/12 text-\[#d70015\]/, "No red rainbow discourse badge");
  assert.doesNotMatch(discourseSection, /bg-\[#af52de\]\/12 text-\[#8944ab\]/, "No purple rainbow discourse badge");
  assert.doesNotMatch(discourseSection, /bg-\[#ff9500\]\/14 text-\[#b25000\]/, "No orange rainbow discourse badge");
});
