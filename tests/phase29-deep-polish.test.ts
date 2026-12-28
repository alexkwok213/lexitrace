import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Phase 29: globals.css defines [data-dark='true'] semantic variables and .apple-modal light insulation", () => {
  const css = readFile("src/app/globals.css");
  assert.match(css, /\[data-dark="true"\]\s*\{/);
  assert.match(css, /--bg-surface:\s*#222226/);
  assert.match(css, /--text-main:\s*#f5f5f7/);
  assert.match(css, /--accent:\s*#64d2ff/);
  assert.match(css, /\[data-dark="true"\]\s+\.apple-modal\s*\{/);
});

test("Phase 29: GuideAnnotationBlock removes undefined CSS vars, Tailwind dark: classes, and empty-para clutter", () => {
  const src = readFile("src/components/GuideAnnotationBlock.tsx");
  assert.equal(src.includes("var(--text-primary)"), false, "should not reference undefined --text-primary");
  assert.equal(/\bdark:/.test(src), false, "should not rely on Tailwind dark: media query");
  assert.equal(/\bfont-serif\b(?!-)/.test(src), false, "should use font-serif-reading instead of font-serif");
  assert.match(src, /isDarkSurface\?:\s*boolean/);
  assert.match(src, /group-hover\/para:opacity-100/);
});

test("Phase 29: ReaderView wires isDarkSurface, cross-doc key, group/para, zero-AI dark pills, and batch-add advanced words", () => {
  const src = readFile("src/components/ReaderView.tsx");
  assert.match(src, /group\/para reader-paragraph/);
  assert.match(src, /key=\{\`\$\{activeDoc\.id\}:\$\{idx\}:\$\{guide\?\.guideStyle \|\| ""\}\`\}/);
  assert.match(src, /isDarkSurface=\{isDarkSurface\}/);
  assert.equal(src.includes("dark:text-amber-300"), false, "zero-AI strip should not use Tailwind dark:text-amber-300");
  assert.equal(src.includes("dark:text-indigo-300"), false, "zero-AI strip should not use Tailwind dark:text-indigo-300");
  assert.equal(src.includes("dark:text-sky-300"), false, "zero-AI strip should not use Tailwind dark:text-sky-300");
  assert.equal(src.includes("dark:text-violet-300"), false, "zero-AI strip should not use Tailwind dark:text-violet-300");
  assert.match(src, /批量加入超纲词/);
});
