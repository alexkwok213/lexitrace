import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const readFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 38: GlobalSearchModal uses Spotlight monochrome category icons", () => {
  const modal = readFile("src/components/GlobalSearchModal.tsx");
  const start = modal.indexOf("const TYPE_META");
  const end = modal.indexOf("const QUICK_ASK_PROMPTS");
  assert.ok(start > 0 && end > start, "TYPE_META block found");
  const typeMetaBlock = modal.slice(start, end);

  for (const banned of [
    "text-emerald-600",
    "text-amber-600",
    "text-purple-600",
    "text-rose-600",
    "text-sky-600",
  ]) {
    assert.equal(
      typeMetaBlock.includes(banned),
      false,
      `GlobalSearchModal TYPE_META should not use rainbow icon color: ${banned}`
    );
  }
});

test("Phase 38: ReaderPopover and SettingsModal retire yellow sticky-note callouts", () => {
  const popover = readFile("src/components/ReaderPopover.tsx");
  const settings = readFile("src/components/SettingsModal.tsx");

  assert.equal(
    popover.includes("bg-amber-50/75 border-amber-200/80"),
    false,
    "ReaderPopover existing-vocab badge uses calm monochrome surface"
  );
  assert.equal(
    settings.includes("bg-amber-50/80 border border-amber-200/70"),
    false,
    "SettingsModal backup notice uses neutral Apple surface"
  );
});
