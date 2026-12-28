import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  detectArticleDomain,
  resolveContextualGloss,
  cleanShortChineseGloss,
  isFalsePositivePhraseInContext,
} from "../src/lib/contextual-gloss";
import { BUILTIN_PHRASES } from "../src/lib/guide-annotations";
import {
  exportArticleToObsidianMarkdown,
  exportVocabToAnkiTsv,
} from "../src/lib/knowledge-export";
import type { DocumentItem, HighlightItem, VocabCard } from "../src/lib/types";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 75: expanded 4-domain glosses, angle-bracket tag stripping, and causative guards", () => {
  const bizDoc = "Our ARR growth and unit economics improved before signing the term sheet and cap table update.";
  assert.equal(detectArticleDomain([bizDoc]), "business");
  assert.equal(resolveContextualGloss("cap table", "raw", "business"), "股权结构表");
  assert.equal(resolveContextualGloss("headwind", "raw", "business"), "逆风；不利因素");

  const acadDoc = "The longitudinal cohort study tested the null hypothesis using p-value and a literature review.";
  assert.equal(detectArticleDomain([acadDoc]), "academic");
  assert.equal(resolveContextualGloss("null hypothesis", "raw", "academic"), "零假设");
  assert.equal(resolveContextualGloss("outlier", "raw", "academic"), "异常值；离群点");

  const techDoc = "Our LLM agentic orchestrator uses distillation, quantization, and reranking to reduce latency.";
  assert.equal(detectArticleDomain([techDoc]), "tech");
  assert.equal(resolveContextualGloss("distillation", "raw", "tech"), "模型蒸馏");
  assert.equal(resolveContextualGloss("reranking", "raw", "tech"), "重排精排");

  // Strips 〈美〉 / 〈英〉 / [计] bracket prefixes cleanly
  assert.equal(cleanShortChineseGloss("〈美〉〈口〉非常棒的"), "非常棒的");

  // Extended causative phrase false-positive guards
  const checkFP = (phrase: string, sentence: string) => {
    const start = sentence.toLowerCase().indexOf(phrase);
    return isFalsePositivePhraseInContext(phrase, sentence, start, start + phrase.length);
  };
  assert.equal(checkFP("find it", "Many engineers find it hard to debug async races."), true);
  assert.equal(checkFP("leave it", "We decided to leave it open for further discussion."), true);
  assert.equal(checkFP("give it", "Let us give it a try before rewriting."), true);

  // Built-in argumentation discourse phrases
  assert.ok(BUILTIN_PHRASES["in light of"]);
  assert.ok(BUILTIN_PHRASES["at the expense of"]);
  assert.ok(BUILTIN_PHRASES["on the grounds that"]);
});

test("Phase 76–83: zero residual Tailwind candy/red color classes across all components", () => {
  const compDir = path.join(ROOT, "src/components");
  const files = fs.readdirSync(compDir).filter((f) => f.endsWith(".tsx"));
  const banned =
    /\b(?:bg-red-|text-red-|hover:!text-red-|hover:text-red-|bg-rose-|text-rose-|border-rose-|bg-amber-|text-amber-|border-amber-|bg-emerald-|text-emerald-|border-emerald-)/;

  for (const file of files) {
    const src = fs.readFileSync(path.join(compDir, file), "utf8");
    const match = src.match(banned);
    assert.equal(
      match,
      null,
      `${file} should have zero residual Tailwind red/rose/amber/emerald classes, found: ${match?.[0]}`
    );
  }
});

test("Phase 76–83: accessibility dialogs, search clear buttons, slow dictation hotkey, and dark modal isolation", () => {
  const settingsSrc = readSrc("src/components/SettingsModal.tsx");
  assert.ok(settingsSrc.includes('role="dialog"'));
  assert.ok(settingsSrc.includes('aria-modal="true"'));

  const readerSrc = readSrc("src/components/ReaderView.tsx");
  assert.ok(readerSrc.includes('aria-label={lightboxImage.alt || "图片预览"}'));

  const popoverSrc = readSrc("src/components/ReaderPopover.tsx");
  assert.ok(popoverSrc.includes('aria-label="查词与释义"'));

  const reviewSrc = readSrc("src/components/ReviewView.tsx");
  assert.ok(reviewSrc.includes('autoCorrect="off"'));
  assert.ok(reviewSrc.includes("const slow = e.shiftKey;"));

  for (const view of [
    "src/components/LibraryView.tsx",
    "src/components/VocabView.tsx",
    "src/components/SentencesView.tsx",
    "src/components/StudyHistoryView.tsx",
    "src/components/ConceptsNotesView.tsx",
  ]) {
    const src = readSrc(view);
    assert.ok(src.includes('aria-label="清空搜索"'), `${view} should provide clear-search button`);
  }

  const searchModalSrc = readSrc("src/components/GlobalSearchModal.tsx");
  assert.ok(searchModalSrc.includes('role="option"'));
  assert.ok(searchModalSrc.includes("apple-alert-error"));

  const css = readSrc("src/app/globals.css");
  assert.ok(css.includes('[data-dark="true"] .apple-modal .apple-alert-error'));
});

test("Phase 84: Obsidian export auto-attaches domain tag and Anki TSV resolves contextual gloss", () => {
  const doc: DocumentItem = {
    id: "doc-tech-1",
    title: "Agent Harness Engineering",
    kind: "article",
    paragraphs: [
      "The codebase and documentation live in a single git repository with CI benchmarks.",
    ],
    createdAt: "2026-12-28T00:00:00Z",
    updatedAt: "2026-12-28T00:00:00Z",
    status: "reading",
    bookmarked: false,
    tags: [],
  };
  const md = exportArticleToObsidianMarkdown({
    doc,
    highlights: [],
    vocabCards: [],
    exportedAt: "2026-12-28",
  });
  assert.ok(md.includes("domain/tech"), "Obsidian frontmatter should include domain/tech tag");

  const vocab: VocabCard[] = [
    {
      id: "v1",
      word: "repository",
      lemma: "repository",
      phonetic: "rɪˈpɒzətri",
      pos: "n.",
      meaning: "n. 贮藏所；仓库",
      status: "learning",
      bookmarked: false,
      srsStage: 1,
      reviewCount: 1,
      createdAt: "2026-12-28T00:00:00Z",
      nextReviewAt: "2026-12-29T00:00:00Z",
    },
  ];
  const highlights: HighlightItem[] = [
    {
      id: "h1",
      documentId: "doc-tech-1",
      type: "word",
      paragraphIndex: 0,
      startOffset: 0,
      endOffset: 10,
      selectedText: "repository",
      lemma: "repository",
      contextSentence: "The codebase and documentation live in a single git repository with CI benchmarks.",
      createdAt: "2026-12-28T00:00:00Z",
    },
  ];
  const tsv = exportVocabToAnkiTsv(vocab, highlights);
  assert.ok(tsv.includes("代码仓库"), `Anki TSV should resolve tech gloss, got: ${tsv}`);
});
