import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Phase 30: ReviewView supports weak-card recap and one-click targeted redrill", () => {
  const src = readFile("src/components/ReviewView.tsx");
  assert.match(src, /startCustomSession/);
  assert.match(src, /weakSessionCards/);
  assert.match(src, /本轮生疏词回顾/);
  assert.match(src, /重练生疏词/);
});

test("Phase 30: ReaderView renders top hairline reading progressbar", () => {
  const src = readFile("src/components/ReaderView.tsx");
  assert.match(src, /role="progressbar"/);
  assert.match(src, /aria-label="阅读进度"/);
  assert.match(src, /aria-valuenow=\{progressPct\}/);
});

test("Phase 30: ReaderPopover and HomeDashboardView clean up remaining dark: and font-serif mismatches", () => {
  const popover = readFile("src/components/ReaderPopover.tsx");
  const home = readFile("src/components/HomeDashboardView.tsx");
  assert.equal(popover.includes("dark:ring-zinc-900"), false, "ReaderPopover should use explicit isDark ternary");
  assert.equal(/\bfont-serif\b(?!-)/.test(home), false, "HomeDashboardView should use font-serif-reading");
});
