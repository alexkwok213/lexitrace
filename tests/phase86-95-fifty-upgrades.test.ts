import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  cleanShortChineseGloss,
  isFalsePositivePhraseInContext,
  resolveContextualGloss,
} from "../src/lib/contextual-gloss";
import {
  exportLookupHistoryMarkdown,
  exportSentencesToMarkdown,
  exportSingleConceptCardMarkdown,
  exportWeeklyDigestMarkdown,
} from "../src/lib/knowledge-export";
import type { KnowledgeState } from "../src/lib/types";

const ROOT = path.resolve(process.cwd());
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function makeSampleState(): KnowledgeState {
  const now = new Date().toISOString();
  return {
    documents: [
      {
        id: "doc-tech",
        title: "Building Reliable Agent Loops",
        kind: "article",
        status: "reading",
        bookmarked: false,
        tags: [],
        paragraphs: [
          "The agent loop stores state in a Git repository and validates each tool call before compaction.",
          "Using prompt caching and speculative decoding cuts latency across the board.",
        ],
        createdAt: now,
        updatedAt: now,
      },
    ],
    highlights: [
      {
        id: "hl-1",
        documentId: "doc-tech",
        type: "sentence",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 52,
        selectedText: "The agent loop stores state in a Git repository.",
        contextSentence: "The agent loop stores state in a Git repository.",
        translation: "智能体循环将状态保存在 Git 代码仓库中。",
        createdAt: now,
      },
      {
        id: "hl-2",
        documentId: "doc-tech",
        type: "word",
        paragraphIndex: 0,
        startOffset: 37,
        endOffset: 47,
        selectedText: "repository",
        lemma: "repository",
        contextSentence: "The agent loop stores state in a Git repository.",
        createdAt: now,
      },
    ],
    vocabCards: [
      {
        id: "vc-1",
        word: "repository",
        lemma: "repository",
        meaning: "n. 贮藏所；仓库",
        bookmarked: false,
        status: "learning",
        srsStage: 1,
        reviewCount: 1,
        nextReviewAt: now,
        createdAt: now,
      },
    ],
    concepts: [
      {
        id: "cp-1",
        documentId: "doc-tech",
        title: "Agent Loop",
        englishTerm: "agent loop",
        summary: "An iterative observe-think-act cycle with tool calls and checkpoints.",
        example: "Each checkpoint lets the agent loop recover gracefully.",
        relatedWords: ["checkpoint", "compaction"],
        createdAt: now,
      },
    ],
    cornellNotes: [],
    lookupHistory: [
      {
        id: "lh-1",
        mode: "word",
        documentId: "doc-tech",
        selectedText: "repository",
        lemma: "repository",
        translation: "n. 贮藏所；仓库",
        contextSentence: "The agent loop stores state in a Git repository.",
        paragraphIndex: 0,
        startOffset: 37,
        endOffset: 47,
        createdAt: now,
      },
      {
        id: "lh-2",
        mode: "word",
        documentId: "doc-tech",
        selectedText: "repository",
        lemma: "repository",
        translation: "n. 贮藏所；仓库",
        contextSentence: "Clone the repository locally.",
        paragraphIndex: 0,
        startOffset: 10,
        endOffset: 20,
        createdAt: now,
      },
    ],
    readingProgress: {},
    chatsByDoc: {},
    customSkills: [],
    settings: {
      provider: "openai-compatible",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      apiKey: "",
    },
  };
}

test("Phase 86: contextual-gloss expands tech/business/academic/general lexicons, mid-string tag stripping & idiom guards", () => {
  assert.equal(resolveContextualGloss("rag", "破布", "tech"), "检索增强生成 (RAG)");
  assert.equal(resolveContextualGloss("compaction", "压实", "tech"), "上下文压缩");
  assert.equal(resolveContextualGloss("speculative decoding", "", "tech"), "推测解码");
  assert.equal(resolveContextualGloss("net retention", "", "business"), "净收入留存率 (NDR)");
  assert.equal(resolveContextualGloss("operating leverage", "", "business"), "经营杠杆");
  assert.equal(resolveContextualGloss("ablation", "消融", "academic"), "消融实验");
  assert.equal(resolveContextualGloss("inductive bias", "", "academic"), "归纳偏置");
  assert.equal(resolveContextualGloss("at first glance", "", "general"), "乍一看；初看之下");
  assert.equal(resolveContextualGloss("case in point", "", "general"), "恰当的例证");

  assert.equal(cleanShortChineseGloss("n. 代码 [计] 仓库"), "代码 仓库");
  assert.equal(cleanShortChineseGloss("v. 推进〈口〉进程"), "推进 进程");

  const p1 = "We can see it clearly now.";
  assert.equal(isFalsePositivePhraseInContext("see it", p1, 7, 13), false);
  const p2 = "We can see it work in production.";
  assert.equal(isFalsePositivePhraseInContext("see it", p2, 7, 13), true);
  const p3 = "Let's call it done for today.";
  assert.equal(isFalsePositivePhraseInContext("call it", p3, 6, 13), true);
  const p4 = "We should play it safe.";
  assert.equal(isFalsePositivePhraseInContext("play it", p4, 10, 17), true);

  const guideSrc = read("src/lib/guide-annotations.ts");
  for (const phrase of [
    "at first glance",
    "by extension",
    "in its own right",
    "at face value",
    "across the board",
    "all things considered",
    "to be sure",
    "case in point",
    "in hindsight",
    "by and large",
  ]) {
    assert.ok(guideSrc.includes(phrase), `BUILTIN_PHRASES missing "${phrase}"`);
  }
});

test("Phase 87: knowledge-export concept card, lookup history, contextual weekly digest & domain-tagged sentences", () => {
  const state = makeSampleState();

  const conceptMd = exportSingleConceptCardMarkdown(state.concepts[0], state.documents[0]);
  assert.ok(conceptMd.includes("type: concept-card"));
  assert.ok(conceptMd.includes("domain/tech"));
  assert.ok(conceptMd.includes("[[checkpoint]]"));
  assert.ok(conceptMd.includes("[[Building Reliable Agent Loops]]"));

  const historyMd = exportLookupHistoryMarkdown(state.lookupHistory, state.documents);
  assert.ok(historyMd.includes("lookup-history"));
  assert.ok(historyMd.includes("代码仓库；仓库"));
  assert.ok(historyMd.includes("查过 2 次"));

  const digestMd = exportWeeklyDigestMarkdown({ state, days: 7 });
  assert.ok(digestMd.includes("代码仓库；仓库"));
  assert.ok(!digestMd.includes("贮藏所"));

  const sentencesMd = exportSentencesToMarkdown(state.highlights, state.documents);
  assert.ok(sentencesMd.includes("domain/tech"));

  const conceptsUi = read("src/components/ConceptsNotesView.tsx");
  assert.ok(conceptsUi.includes("exportSingleConceptCardMarkdown"));
  assert.ok(conceptsUi.includes("复制概念卡"));
  assert.ok(conceptsUi.includes("tabular-nums"));
});

test("Phase 88–89: StudyHistoryView export/copy/escape + LibraryList & WebImport keyboard & accessibility upgrades", () => {
  const historyUi = read("src/components/StudyHistoryView.tsx");
  assert.ok(historyUi.includes("exportLookupHistoryMarkdown"));
  assert.ok(historyUi.includes("导出记录"));
  assert.ok(historyUi.includes("tabular-nums"));

  const libraryUi = read("src/components/LibraryList.tsx");
  assert.ok(libraryUi.includes("tabIndex={0}"));
  assert.ok(libraryUi.includes('e.key === "Enter"'));
  assert.ok(libraryUi.includes("tabular-nums"));

  const webImportUi = read("src/components/WebImport.tsx");
  assert.ok(webImportUi.includes('autoComplete="url"'));
  assert.ok(webImportUi.includes("spellCheck={false}"));
  assert.ok(webImportUi.includes('type="submit"'));
  assert.ok(webImportUi.includes("tabular-nums"));
});

test("Phase 90–91: GlobalSearchModal listbox/escape-clear & AICompanionSidebar a11y + tabular-nums", () => {
  const searchUi = read("src/components/GlobalSearchModal.tsx");
  assert.ok(searchUi.includes('role="listbox"'));
  assert.ok(searchUi.includes("aria-activedescendant"));
  assert.ok(searchUi.includes("global-search-opt-"));
  assert.ok(searchUi.includes("找到 {results.length} 条匹配结果"));

  const aiUi = read("src/components/AICompanionSidebar.tsx");
  assert.ok(aiUi.includes('aria-label="输入伴读问题"'));
  assert.ok(aiUi.includes('aria-label="复制回复"'));
  assert.ok(aiUi.includes('aria-label="重新生成回复"'));
  assert.ok(aiUi.includes('aria-label="朗读回复"'));
  assert.ok(aiUi.includes('aria-label="发送问题"'));
  assert.ok(aiUi.includes('aria-label="停止生成"'));
  assert.ok(aiUi.includes('className="tabular-nums">正在思考 · {elapsedSec}s</span>'));
});

test("Phase 92–94: Dialog/Auth/Reader/Sidebar/Settings semantics, keyboard shortcuts & spellCheck hygiene", () => {
  const confirmUi = read("src/components/ConfirmDialog.tsx");
  assert.ok(confirmUi.includes('aria-labelledby="confirm-dialog-title"'));
  assert.ok(confirmUi.includes("aria-describedby"));

  const cloudUi = read("src/components/CloudSyncModal.tsx");
  assert.ok(cloudUi.includes("spellCheck={false}"));

  const accountUi = read("src/components/AccountView.tsx");
  assert.ok(accountUi.includes('e.key === "Escape"'));
  assert.ok(accountUi.includes("spellCheck={false}"));

  const speechUi = read("src/components/ReaderSpeech.tsx");
  assert.ok(speechUi.includes('aria-label="朗读设置"'));
  assert.ok(speechUi.includes("focus-visible:ring-2"));

  const changesUi = read("src/components/ReaderChanges.tsx");
  assert.ok(changesUi.includes("e.metaKey || e.ctrlKey"));

  const pdfUi = read("src/components/PdfOriginal.tsx");
  assert.ok(pdfUi.includes('e.key === "ArrowLeft"'));
  assert.ok(pdfUi.includes('e.key === "ArrowRight"'));
  assert.ok(pdfUi.includes('inputMode="numeric"'));
  assert.ok(pdfUi.includes('aria-label="重置缩放为适应页宽"'));

  const whatsNewUi = read("src/components/WhatsNewView.tsx");
  assert.ok(whatsNewUi.includes('aria-current={active ? "page" : undefined}'));
  assert.ok(whatsNewUi.includes("tabular-nums"));

  const sidebarUi = read("src/components/Sidebar.tsx");
  assert.ok(sidebarUi.includes('aria-label="主导航"'));
  assert.ok(sidebarUi.includes('aria-current={active ? "page" : undefined}'));

  const settingsUi = read("src/components/SettingsModal.tsx");
  assert.ok(settingsUi.includes('role="tablist"'));
  assert.ok(settingsUi.includes('role="tab"'));
  assert.ok(settingsUi.includes("spellCheck={false}"));
  assert.ok(settingsUi.includes("tabular-nums"));
});

test("Phase 95: Apple monochrome palette hygiene across all modified components", () => {
  const modifiedComponents = [
    "src/components/ConfirmDialog.tsx",
    "src/components/CloudSyncModal.tsx",
    "src/components/AccountView.tsx",
    "src/components/ConceptsNotesView.tsx",
    "src/components/StudyHistoryView.tsx",
    "src/components/LibraryList.tsx",
    "src/components/WebImport.tsx",
    "src/components/ReaderSpeech.tsx",
    "src/components/ReaderChanges.tsx",
    "src/components/WhatsNewView.tsx",
    "src/components/GlobalSearchModal.tsx",
    "src/components/PdfOriginal.tsx",
    "src/components/Sidebar.tsx",
    "src/components/AICompanionSidebar.tsx",
    "src/components/SettingsModal.tsx",
  ];
  const forbidden = /\b(?:bg|text|border)-(?:red|rose|amber|emerald)-\d+/;
  for (const rel of modifiedComponents) {
    const content = read(rel);
    assert.ok(!forbidden.test(content), `Forbidden Tailwind color class found in ${rel}`);
  }
});
