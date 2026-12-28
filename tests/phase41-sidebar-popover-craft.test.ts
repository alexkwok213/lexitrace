import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 41: ReaderPopover uses editorial headword scale, quiet monochrome audio pills & left-bordered note preview", () => {
  const popover = read("src/components/ReaderPopover.tsx");

  assert.ok(popover.includes('text-[20px] tracking-[-0.02em]'), "word headword should use refined 20px editorial scale");
  assert.ok(popover.includes('font-serif-reading italic text-[12.5px]'), "word POS should use editorial italic serif");
  assert.ok(!popover.includes('bg-[#0071E3]/10 text-[#0066cc]'), "headword audio buttons should be quiet monochrome at rest");
  assert.ok(!popover.includes('bg-[#f0f7ff]'), "saved note preview should use neutral left-bordered callout instead of blue tint box");
});

test("Phase 41: AICompanionSidebar uses calm graphite ink user bubbles & monochrome composer controls", () => {
  const sidebar = read("src/components/AICompanionSidebar.tsx");

  assert.ok(
    sidebar.includes('rounded-2xl rounded-br-md bg-[#1d1d1f] text-white'),
    "user chat bubbles should use calm graphite ink next to the reading surface"
  );
  assert.ok(
    sidebar.includes('w-7 h-7 rounded-full bg-[#1d1d1f] text-white hover:bg-[#3a3a3e]'),
    "send button should match monochrome graphite composer chrome"
  );
  assert.ok(
    sidebar.includes('border-l-2 border-[#1d1d1f]/30 pl-2'),
    "quote preview should use subtle ink border"
  );
});
