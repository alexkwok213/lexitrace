import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd());

test("Phase 53: ReviewView uses editorial serif context sentences, italic POS, and tactile SRS buttons", () => {
  const review = fs.readFileSync(path.join(ROOT, "src/components/ReviewView.tsx"), "utf8");
  assert.match(review, /font-serif-reading italic text-\[#6e6e73\]/, "ReviewView POS uses editorial serif italic");
  assert.match(review, /font-serif-reading text-\[14\.5px\] text-\[#1d1d1f\]/, "Revealed context sentence uses serif typography");
  assert.match(review, /active:scale-\[0\.985\]/, "SRS rating buttons have subtle tactile press");
});

test("Phase 54: HomeDashboardView radar eliminates last #5E5CE6 purple gradient & VocabView aligns POS/phrase badges", () => {
  const home = fs.readFileSync(path.join(ROOT, "src/components/HomeDashboardView.tsx"), "utf8");
  assert.doesNotMatch(home, /#5E5CE6/i, "Zero AI purple gradient left in HomeDashboardView radar SVG");
  assert.match(home, /fill="rgba\(29, 29, 31, 0\.08\)"/, "Radar chart uses quiet monochrome graphite fill");

  const vocab = fs.readFileSync(path.join(ROOT, "src/components/VocabView.tsx"), "utf8");
  assert.match(vocab, /font-serif-reading italic text-\[14\.5px\] text-\[#6e6e73\]/, "VocabView POS aligns to Apple Dictionary serif italic");
});
