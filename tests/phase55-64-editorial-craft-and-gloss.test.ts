import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cleanShortChineseGloss, resolveContextualGloss } from "../src/lib/contextual-gloss";
import {
  exportArticleToObsidianMarkdown,
  exportArticleToPrintableHtml,
} from "../src/lib/knowledge-export";
import type { DocumentItem } from "../src/lib/types";

const ROOT = path.resolve(process.cwd());

test("Phase 55: HomeDashboardView converges rainbow exam bands & quests to Apple monochrome graphite", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/components/HomeDashboardView.tsx"), "utf8");
  assert.match(src, /const EDITORIAL_BAND_STYLE =/, "Uses single monochrome band style");
  for (const hex of ["#0EA5E9", "#6366F1", "#8B5CF6", "#F59E0B", "#EC4899"]) {
    assert.ok(!src.includes(hex), `No rainbow exam band hex ${hex}`);
  }
  assert.doesNotMatch(src, /bg-\[#34C759\]\/\[0\.06\]/, "No loud green completed quest card");
});

test("Phase 56: Expanded contextual glosses & cleanShortChineseGloss deduplication", () => {
  assert.equal(resolveContextualGloss("by design", "按设计", "general"), "刻意如此；设计使然");
  assert.equal(resolveContextualGloss("first principles", "第一原理", "general"), "第一性原理");
  assert.equal(resolveContextualGloss("ship", "船", "tech"), "发布上线");
  assert.equal(resolveContextualGloss("friction", "摩擦", "tech"), "阻力；摩擦成本");
  assert.equal(cleanShortChineseGloss("验证；验证..."), "验证");
  assert.equal(cleanShortChineseGloss("知识库（收集可用于执行…"), "知识库");
});

test("Phase 57-63: Oxford/Popover, Reader, GuideBlock, Search/Sidebar, Library, Review & WhatsNew craft", () => {
  const oxford = fs.readFileSync(path.join(ROOT, "src/components/OxfordEntryPanel.tsx"), "utf8");
  assert.doesNotMatch(oxford, /#70baff/, "Removed legacy #70baff blue");
  assert.match(oxford, /font-serif-reading text-\[13px\]/, "Oxford English examples use serif reading font");

  const popover = fs.readFileSync(path.join(ROOT, "src/components/ReaderPopover.tsx"), "utf8");
  assert.match(popover, /active:scale-\[0\.96\]/, "Headword audio buttons have tactile press");

  const reader = fs.readFileSync(path.join(ROOT, "src/components/ReaderView.tsx"), "utf8");
  assert.match(reader, /guide\?\.zhTitle \? "" : "font-serif-reading "/, "English Guide title falls back to serif");

  const block = fs.readFileSync(path.join(ROOT, "src/components/GuideAnnotationBlock.tsx"), "utf8");
  assert.match(block, /focus-visible:ring-2/, "Quiz options have keyboard focus ring");

  const search = fs.readFileSync(path.join(ROOT, "src/components/GlobalSearchModal.tsx"), "utf8");
  assert.doesNotMatch(search, /text-rose-600/, "Unified Apple red in GlobalSearchModal");
  assert.match(search, /aria-live="polite"/, "GlobalSearchModal announces AI status");

  const sidebar = fs.readFileSync(path.join(ROOT, "src/components/AICompanionSidebar.tsx"), "utf8");
  assert.match(sidebar, /aria-live="polite"/, "AICompanionSidebar announces streaming output");

  const lib = fs.readFileSync(path.join(ROOT, "src/components/LibraryView.tsx"), "utf8");
  assert.doesNotMatch(lib, /text-rose-500/, "Unified Apple red in LibraryView");

  const review = fs.readFileSync(path.join(ROOT, "src/components/ReviewView.tsx"), "utf8");
  assert.match(review, /border-l-\[#34C759\] text-\[#1d1d1f\]/, "Cloze exact banner uses Apple white hairline card");
  assert.doesNotMatch(review, /bg-rose-500\/10 text-rose-600/, "Weak card pill uses Apple system red");

  const whatsNew = fs.readFileSync(path.join(ROOT, "src/components/WhatsNewView.tsx"), "utf8");
  assert.match(whatsNew, /dateLabel\}[\s\S]{0,140}text-balance/, "WhatsNew summary uses balanced wrapping");
});

test("Phase 64: Obsidian & Printable HTML exports apply contextual gloss disambiguation & single @page", () => {
  const doc: DocumentItem = {
    id: "doc-tech-export",
    title: "Harness Engineering",
    kind: "article",
    bookmarked: false,
    tags: [],
    paragraphs: [
      "The entire codebase and documentation lives in a single GitHub repository for LLM agents.",
    ],
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    status: "reading",
    studyGuide: {
      intro: "Summary",
      questions: [],
      paragraphTranslations: {},
      paragraphAnnotations: {
        "0": {
          phrases: [
            { text: "repository", lemma: "repository", meaning: "贮藏所", source: "dict" },
            { text: "lives in", lemma: "live in", meaning: "住在工作的地方", source: "oxford" },
          ],
        },
      },
    },
  };

  const md = exportArticleToObsidianMarkdown({
    doc,
    highlights: [],
    vocabCards: [],
  });
  assert.match(md, /代码仓库；仓库/, "Obsidian export resolves tech repository gloss");
  assert.match(md, /位于；存放在/, "Obsidian export resolves non-residential lives in gloss");
  assert.ok(!md.includes("贮藏所"), "Obsidian export does not leak archaic gloss");

  const html = exportArticleToPrintableHtml({
    doc,
    highlights: [],
    vocabCards: [],
  });
  assert.match(html, /代码仓库；仓库/, "Printable HTML export resolves tech repository gloss");
  assert.match(html, /位于；存放在/, "Printable HTML export resolves lives in gloss");
  assert.equal((html.match(/@page\s*\{/g) || []).length, 1, "Printable HTML has exactly one @page rule");
});
