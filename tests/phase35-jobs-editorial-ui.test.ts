import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const readFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 35: ReaderView and AICompanionSidebar enforce anti-clipping flex constraints", () => {
  const reader = readFile("src/components/ReaderView.tsx");
  const companion = readFile("src/components/AICompanionSidebar.tsx");

  assert.match(
    reader,
    /flex-1 min-w-0 flex flex-col h-full overflow-hidden/,
    "ReaderView main editorial column must include min-w-0 so it never pushes the right sidebar off-screen"
  );
  assert.match(
    companion,
    /shrink-0 min-w-0 overflow-hidden bg-\[#F5F5F7\]/,
    "AICompanionSidebar aside must constrain horizontal overflow"
  );
  assert.match(
    companion,
    /flex-1 min-w-0 overflow-y-auto overflow-x-hidden/,
    "AICompanionSidebar chat stream must disallow horizontal overflow"
  );
  assert.match(
    companion,
    /ai-markdown min-w-0 overflow-x-hidden text-\[#1d1d1f\] break-words \[overflow-wrap:anywhere\]/,
    "AICompanionSidebar markdown container must wrap long tokens cleanly"
  );
});

test("Phase 35: Top reading toolbar collapses secondary actions into ⋯ menu and widens doc selector", () => {
  const reader = readFile("src/components/ReaderView.tsx");

  assert.match(reader, /max-w-\[380px\]/, "Document selector gets generous width");
  assert.match(reader, /aria-label="更多阅读工具"/, "Desktop + mobile unified ⋯ More menu exists");
  assert.match(reader, /role="menu"/, "More menu uses semantic menu role");
  assert.match(reader, /打印精读讲义 \(PDF\)/, "Printable handout action preserved inside More menu");
  assert.match(reader, /导出 Obsidian 笔记/, "Obsidian export action preserved inside More menu");
});

test("Phase 35: Editorial minimalism — suppresses 本地文件 subtitle, collapses rainbow pill soup into 精读选项 popover, removes duplicate divider", () => {
  const reader = readFile("src/components/ReaderView.tsx");

  assert.match(
    reader,
    /\^本地文件\\s\*\[:：\]/,
    "Suppresses mechanical 本地文件: prefix in article byline"
  );
  assert.match(reader, /data-guide-options-btn/, "Renders quiet 精读选项 popover trigger");
  assert.match(reader, /data-guide-options-popover/, "Renders Apple-styled 精读选项 popover");
  assert.match(reader, /精读选项/, "Labels consolidated guide options control");

  // Ensure the 6-color rainbow pill classes were purged from the Guide top bar
  const guideStart = reader.indexOf("GUIDE MODE TOP SECTIONS");
  const guideEnd = reader.indexOf("MAIN FLOWING EDITORIAL PARAGRAPHS");
  assert.ok(guideStart > 0 && guideEnd > guideStart, "Guide section markers found");
  const guideBlock = reader.slice(guideStart, guideEnd);

  for (const banned of [
    "border-teal-400",
    "border-indigo-400",
    "border-sky-400",
    "border-violet-400",
    "border-emerald-400",
    "border-cyan-400",
    "<hr className={ts.border} />",
  ]) {
    assert.equal(
      guideBlock.includes(banned),
      false,
      `Guide section should not contain legacy clutter: ${banned}`
    );
  }
});
