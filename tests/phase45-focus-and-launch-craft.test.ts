import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 45: globals.css provides native focus-visible rings and unified speech/action accent tokens", () => {
  const css = read("src/app/globals.css");
  for (const selector of [
    ".apple-btn:focus-visible",
    ".apple-btn-primary:focus-visible",
    ".apple-btn-dark:focus-visible",
    ".apple-icon-btn:focus-visible",
  ]) {
    assert.ok(css.includes(selector), `globals.css should define ${selector}`);
  }
  assert.ok(
    css.includes('[data-dark="true"] ::highlight(reader-speech)'),
    "globals.css should provide dark-mode reader-speech highlight styling"
  );
  assert.ok(
    css.includes("--reader-action-color: #64d2ff;"),
    "globals.css should align dark-mode reader-action color to #64d2ff"
  );
  assert.ok(
    !css.includes("#106eca"),
    "globals.css should not retain legacy off-brand #106eca reader-action blue"
  );
});

test("Phase 45: app initial loading splash displays monochrome LexiTrace brand emblem", () => {
  const page = read("src/app/app/page.tsx");
  assert.ok(
    page.includes("w-10 h-10 rounded-[11px] bg-[#1d1d1f] text-white flex items-center justify-center shadow-sm"),
    "Initial loading splash should render monochrome graphite LexiTrace emblem"
  );
  assert.ok(
    page.includes('tracking-[-0.02em] text-[#1d1d1f]'),
    "Initial loading splash should display tight-tracked LexiTrace wordmark"
  );
});
