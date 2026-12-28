import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 43: LibraryList eliminates 5-color rainbow file tiles and emerald badges", () => {
  const src = read("src/components/LibraryList.tsx");
  for (const oldHex of ["#b6531a", "#7754bd", "#ad710a", "#087f72", "#286ace"]) {
    assert.ok(!src.includes(oldHex), `LibraryList should not retain rainbow color ${oldHex}`);
  }
  assert.doesNotMatch(
    src,
    /\b(?:text|bg|border)-emerald-/,
    "LibraryList should not retain emerald badges or checkmarks"
  );
  assert.ok(
    src.includes('color: "#1d1d1f", bg: "#F5F5F7"'),
    "LibraryList fileType tiles should use unified monochrome ink and paper styling"
  );
});

test("Phase 43: VocabView, ReviewView, GlobalSearchModal, and HomeDashboardView clear leftover decorative colors", () => {
  const vocab = read("src/components/VocabView.tsx");
  assert.doesNotMatch(
    vocab,
    /\b(?:text|bg|border)-emerald-/,
    "VocabView should have zero leftover emerald classes"
  );
  assert.ok(
    !vocab.includes("text-amber-800"),
    "VocabView personalNote label should be monochrome ink, not amber"
  );

  const review = read("src/components/ReviewView.tsx");
  assert.ok(
    !review.includes("text-amber-800 mr-1.5\">记忆备注"),
    "ReviewView personalNote label should be monochrome ink, not amber"
  );
  assert.ok(
    review.includes("rounded-full bg-[#1d1d1f] text-white text-[11px] font-medium tabular-nums"),
    "ReviewView streak pill should use monochrome graphite ink"
  );

  const search = read("src/components/GlobalSearchModal.tsx");
  assert.doesNotMatch(
    search,
    /\btext-emerald-600\b/,
    "GlobalSearchModal confirmation checks should be monochrome"
  );

  const home = read("src/components/HomeDashboardView.tsx");
  assert.ok(
    home.includes('<Trophy className="w-4 h-4 text-[#6e6e73]" />'),
    "HomeDashboardView daily quests header icon should be monochrome"
  );
});
