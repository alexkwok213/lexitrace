import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const readFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 36: Sidebar uses monochrome ink for active nav and user avatar", () => {
  const sidebar = readFile("src/components/Sidebar.tsx");
  assert.match(
    sidebar,
    /className=\{active \? "text-\[#1d1d1f\]" : "text-\[#86868b\]"\}/,
    "Active sidebar icon uses restrained monochrome ink"
  );
  assert.match(
    sidebar,
    /w-6 h-6 rounded-full bg-\[#1d1d1f\] text-white/,
    "Sidebar user avatar uses graphite monochrome instead of competing blue circle"
  );
});

test("Phase 36: OxfordEntryPanel uses editorial italic POS headers and quiet ghost example audio buttons", () => {
  const oxford = readFile("src/components/OxfordEntryPanel.tsx");
  assert.match(
    oxford,
    /font-serif-reading italic text-\[12px\] font-medium tracking-wide/,
    "POS header renders as quiet editorial italic typography"
  );
  assert.equal(
    oxford.includes("bg-[#0071E3]/10 text-[#0066cc]"),
    false,
    "Removes loud blue-filled POS and example-audio pills"
  );
});

test("Phase 36: GuideAnnotationBlock uses quiet monochrome marginalia phrase chips", () => {
  const block = readFile("src/components/GuideAnnotationBlock.tsx");
  const start = block.indexOf("Phrase chips");
  const end = block.indexOf("Interactive micro-quiz");
  assert.ok(start > 0 && end > start, "Phrase chips section found");
  const phraseSection = block.slice(start, end);
  assert.equal(
    phraseSection.includes("bg-[#ff9500]/14 text-[#b25000]"),
    false,
    "Removes loud orange Oxford phrase badge from reading flow"
  );
  assert.equal(
    phraseSection.includes("bg-[#5856d6]/12 text-[#5856d6]"),
    false,
    "Removes loud purple AI phrase badge from reading flow"
  );
});

test("Phase 36: HomeDashboardView removes AI purple-blue gradients and enforces single-accent restraint", () => {
  const home = readFile("src/components/HomeDashboardView.tsx");
  assert.equal(
    home.includes("from-[#0071E3] to-[#5E5CE6]"),
    false,
    "Removes purple-blue AI SaaS gradients from HomeDashboardView"
  );
  assert.equal(
    home.includes("rgba(94,92,230,0.05)"),
    false,
    "Removes decorative radial purple glow blob from Hero card"
  );
  assert.equal(
    home.includes("#AF52DE"),
    false,
    "Removes secondary purple accent from daily resurface cards"
  );
});
