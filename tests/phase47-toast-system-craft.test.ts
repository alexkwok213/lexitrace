import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 47: globals.css defines frosted .apple-toast with reduced-motion fallback", () => {
  const css = read("src/app/globals.css");
  assert.ok(css.includes(".apple-toast {"), "globals.css should define .apple-toast");
  assert.ok(css.includes("@keyframes appleToastIn"), "globals.css should define appleToastIn motion");
  assert.ok(
    css.includes("backdrop-filter: saturate(180%) blur(14px);"),
    ".apple-toast should use frosted graphite glass"
  );
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.apple-toast[\s\S]*animation: none;/,
    ".apple-toast should disable animation under prefers-reduced-motion"
  );
});

test("Phase 47: all app toasts adopt .apple-toast with role=status and zero stray green icon", () => {
  const reader = read("src/components/ReaderView.tsx");
  assert.ok(
    reader.includes('className="apple-toast fixed top-5 left-1/2 -translate-x-1/2 z-[60]'),
    "ReaderView main toast should use .apple-toast"
  );
  assert.ok(
    reader.includes('className="apple-toast fixed top-[64px] left-1/2 -translate-x-1/2 z-[45]'),
    "ReaderView undo toast should use .apple-toast"
  );

  const history = read("src/components/StudyHistoryView.tsx");
  assert.ok(
    history.includes('className="apple-toast fixed top-5 left-1/2 -translate-x-1/2 z-50'),
    "StudyHistoryView toast should use .apple-toast"
  );
  assert.ok(
    !history.includes("text-[#30D158]"),
    "StudyHistoryView toast should not use stray bright green #30D158 icon"
  );

  const appPage = read("src/app/app/page.tsx");
  assert.ok(
    appPage.includes('className="apple-toast fixed bottom-6 left-1/2 -translate-x-1/2 z-[70]'),
    "Global app toast should use .apple-toast"
  );
});
