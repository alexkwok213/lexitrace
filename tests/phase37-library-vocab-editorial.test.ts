import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const readFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 37: LibraryView replaces clashing emerald reinforce pills with single-accent Apple restraint", () => {
  const lib = readFile("src/components/LibraryView.tsx");
  assert.equal(
    lib.includes("bg-emerald-600 text-white"),
    false,
    "LibraryView reinforce filter button avoids bright emerald fill"
  );
  assert.equal(
    lib.includes("bg-emerald-50 text-emerald-700"),
    false,
    "LibraryView card badge avoids bright emerald pill"
  );
});

test("Phase 37: VocabView and ReviewView unify concept badges, mastered toggle, and personalNote callout", () => {
  const vocab = readFile("src/components/VocabView.tsx");
  const review = readFile("src/components/ReviewView.tsx");

  assert.equal(
    vocab.includes("bg-purple-500/10 text-purple-700"),
    false,
    "VocabView concept links use monochrome ink instead of purple pill"
  );
  assert.equal(
    vocab.includes("bg-emerald-600 text-white"),
    false,
    "VocabView mastered toggle uses Apple graphite monochrome instead of emerald fill"
  );
  assert.equal(
    vocab.includes("bg-amber-50/80 border border-amber-200/70"),
    false,
    "VocabView personalNote uses refined editorial callout instead of yellow sticky note"
  );
  assert.equal(
    review.includes("bg-amber-50/80 border border-amber-200/70"),
    false,
    "ReviewView personalNote matches VocabView editorial callout"
  );
});
