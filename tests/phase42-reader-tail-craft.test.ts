import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 42: ReaderView tail closure, marks filters, and related cards are strictly monochrome", () => {
  const src = read("src/components/ReaderView.tsx");
  assert.doesNotMatch(
    src,
    /\b(?:text|bg|border)-emerald-/,
    "ReaderView should not retain leftover emerald classes in saved icons or mastery loop pills"
  );
  assert.ok(
    src.includes('border-[#1d1d1f] bg-[#1d1d1f] text-white font-medium'),
    "Mastery loop completed pills should use crisp graphite ink styling"
  );
  assert.ok(
    src.includes('<Keyboard className="w-4 h-4 text-[#6e6e73]" />'),
    "Shortcuts modal header icon should be monochrome"
  );
  assert.ok(
    src.includes('<Network className={`w-4 h-4 ${ts.muted}`} />') &&
      src.includes('<Network className={`w-3.5 h-3.5 ${ts.muted}`} />'),
    "Related docs section icons should be monochrome in both guide and original modes"
  );
});

test("Phase 42: ReaderChanges and ReaderSpeech dialogs match Apple modal craft", () => {
  const changes = read("src/components/ReaderChanges.tsx");
  assert.doesNotMatch(
    changes,
    /\bbg-emerald-500\//,
    "ReaderChanges diff highlight should not use emerald"
  );
  assert.ok(
    changes.includes("backdrop:backdrop-blur-[2px]"),
    "ReaderChanges dialog should include subtle frosted backdrop blur"
  );
  assert.ok(
    changes.includes('className="apple-icon-btn !w-7 !h-7"'),
    "ReaderChanges close button should use circular apple-icon-btn target"
  );
  assert.ok(
    changes.includes("border-l-2 border-current/25"),
    "ReaderChanges edit quote should use quiet neutral ink border"
  );

  const speech = read("src/components/ReaderSpeech.tsx");
  assert.ok(
    speech.includes("backdrop:backdrop-blur-[2px]"),
    "ReaderSpeech settings dialog should include subtle frosted backdrop blur"
  );
  assert.ok(
    speech.includes('className="apple-icon-btn !w-7 !h-7"'),
    "ReaderSpeech close button should use circular apple-icon-btn target"
  );
});
