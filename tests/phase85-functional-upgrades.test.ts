import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  exportArticleToObsidianMarkdown,
  exportArticleToPrintableHtml,
  exportSingleVocabCardMarkdown,
} from "../src/lib/knowledge-export";
import type { DocumentItem, HighlightItem, VocabCard } from "../src/lib/types";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

const techDoc: DocumentItem = {
  id: "doc-tech-1",
  title: "Git Workflow in Modern Codebases",
  kind: "article",
  status: "reading",
  bookmarked: false,
  tags: [],
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
  paragraphs: [
    "Every developer commits changes to a git repository and validates the CI pipeline before merging a pull request.",
    "Documentation lives in the same codebase so API schemas stay synchronized with production deployments.",
  ],
};

const repoHighlight: HighlightItem = {
  id: "hl-repo-1",
  documentId: "doc-tech-1",
  type: "word",
  selectedText: "repository",
  lemma: "repository",
  paragraphIndex: 0,
  startOffset: 37,
  endOffset: 47,
  contextSentence:
    "Every developer commits changes to a git repository and validates the CI pipeline before merging a pull request.",
  translation: "每位开发者都将改动提交到 git 代码仓库并在合并前验证流水线。",
  createdAt: "2026-12-28T01:00:00.000Z",
};

const repoVocab: VocabCard = {
  id: "vocab-repo-1",
  word: "repository",
  lemma: "repository",
  phonetic: "rɪˈpɒzətri",
  pos: "n.",
  meaning: "贮藏所；仓库；智囊团",
  personalNote: "工程里统一指代码仓库",
  collocations: ["git repository", "monorepo"],
  status: "learning",
  srsStage: 1,
  reviewCount: 2,
  bookmarked: false,
  nextReviewAt: "2026-12-29T00:00:00.000Z",
  createdAt: "2026-12-28T01:00:00.000Z",
};

test("Phase 85: exportSingleVocabCardMarkdown emits YAML frontmatter, contextual gloss, and source wikilink", () => {
  const md = exportSingleVocabCardMarkdown(
    repoVocab,
    [repoHighlight],
    [techDoc],
    "2026-12-28"
  );
  assert.match(md, /type:\s*vocab-card/);
  assert.match(md, /word:\s*repository/);
  assert.match(md, /domain\/tech/);
  assert.match(md, /# repository/);
  assert.match(md, /代码仓库/);
  assert.doesNotMatch(md, /贮藏所/);
  assert.match(md, /记忆备注.*工程里统一指代码仓库/);
  assert.match(md, /\[\[Git Workflow in Modern Codebases\]\]（第 1 段）/);
});

test("Phase 85: Obsidian article export & Printable HTML resolve contextual vocab glosses", () => {
  const md = exportArticleToObsidianMarkdown({
    doc: techDoc,
    highlights: [repoHighlight],
    vocabCards: [repoVocab],
    exportedAt: "2026-12-28",
  });
  assert.match(md, /## 生词与地道表达/);
  assert.match(md, /\[\[repository\]\].*代码仓库/);
  assert.doesNotMatch(md, /\[\[repository\]\].*贮藏所/);

  const html = exportArticleToPrintableHtml({
    doc: techDoc,
    highlights: [repoHighlight],
    vocabCards: [repoVocab],
    exportedAt: "2026-12-28",
  });
  assert.match(html, /本篇生词表/);
  assert.match(html, /代码仓库/);
  assert.doesNotMatch(html, /贮藏所/);
  assert.match(html, /overflow-wrap:\s*anywhere/);
});

test("Phase 85: VocabView supports copying standalone Obsidian vocab card (.md) via button and C shortcut", () => {
  const src = read("src/components/VocabView.tsx");
  assert.match(src, /exportSingleVocabCardMarkdown/);
  assert.match(src, /复制 Obsidian 词卡 \(\.md\) \(C\)/);
  assert.match(src, /key === "c" \|\| key === "C"/);
});

test("Phase 85: ReviewView supports deferring current card to end of session (S) and shows Shift+R / S hints", () => {
  const src = read("src/components/ReviewView.tsx");
  assert.match(src, /handleDeferCard/);
  assert.match(src, /稍后再看 \(S\)/);
  assert.match(src, /e\.key === "s" \|\| e\.key === "S"/);
  assert.match(src, /Shift\+R/);
});

test("Phase 85: SentencesView hide-zh supports keyboard Enter/Space reveal and re-hide button", () => {
  const src = read("src/components/SentencesView.tsx");
  assert.match(src, /role=\{maskZh \? "button" : undefined\}/);
  assert.match(src, /tabIndex=\{maskZh \? 0 : undefined\}/);
  assert.match(src, /recallMode === "hide-zh" && !maskZh/);
});

test("Phase 85: HomeDashboardView recent reading cards support keyboard Enter/Space activation", () => {
  const src = read("src/components/HomeDashboardView.tsx");
  assert.match(src, /role="button"\s+tabIndex=\{0\}/);
  assert.match(src, /if \(e\.key === "Enter" \|\| e\.key === " "\)/);
  assert.match(src, /active:scale-\[0\.99\]/);
});
