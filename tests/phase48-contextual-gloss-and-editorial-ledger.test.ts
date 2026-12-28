import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  cleanShortChineseGloss,
  detectArticleDomain,
  isFalsePositivePhraseInContext,
  resolveContextualGloss,
} from "../src/lib/contextual-gloss";
import { scanParagraphForPhrases, type PhraseLookupMatch } from "../src/lib/guide-annotations";
import { buildPreReadWarmupItems } from "../src/lib/learner-flow";

const ROOT = path.resolve(process.cwd());

test("Phase 48: contextual gloss resolves tech-domain terms accurately and strips verbose dictionary noise", () => {
  const techParas = [
    "All documentation lives in the repository so the agent can validate changes against the codebase.",
    "Engineers ended up building a lightweight knowledge base inside the repo.",
  ];
  const domain = detectArticleDomain(techParas);
  assert.equal(domain, "tech");

  assert.equal(resolveContextualGloss("repository", "n. 贮藏所, 仓库", domain), "代码仓库；仓库");
  assert.equal(resolveContextualGloss("documentation", "n. (总称)文件, 文件编集", domain), "技术文档；文档");
  assert.equal(resolveContextualGloss("validate", "vt. 使有效, 证实", domain), "验证；校验");
  assert.equal(resolveContextualGloss("lives in", "住在工作（或学习）的地方", domain), "位于；存放在");
  assert.equal(resolveContextualGloss("knowledge base", "知识库（收集可用于执行特定任务的知识）", domain), "知识库");
  assert.equal(resolveContextualGloss("ended up", "最终处于（意料或意愿之外的境地）", domain), "最终；结果成了");

  // Clean general gloss strips leading tags and truncated parentheticals
  assert.equal(cleanShortChineseGloss("n. (总称)文件；档案"), "文件；档案");
  assert.equal(cleanShortChineseGloss("知识库（收集可用于执行..."), "知识库");
});

test("Phase 48: rejects causative 'make it + adj' false positive while preserving real idiom 'make it'", () => {
  const mockLookup = (candidates: string[]): PhraseLookupMatch | null => {
    if (candidates.includes("make it")) {
      return { headword: "make it", meaning: "获得成功", kind: "idiom", source: "oxford" };
    }
    return null;
  };

  const p1 = "How do we make it both legible and enforceable for the agent?";
  assert.equal(scanParagraphForPhrases(p1, mockLookup).length, 0);

  const p2 = "These frameworks make it easy to get started.";
  assert.equal(scanParagraphForPhrases(p2, mockLookup).length, 0);

  const p3 = "After years of training, she finally made it.";
  const realHits = scanParagraphForPhrases(p3, mockLookup);
  assert.equal(realHits.length, 1);
  assert.equal(realHits[0]?.lemma, "make it");

  assert.equal(isFalsePositivePhraseInContext("make it", p1, 10, 17), true);
});

test("Phase 48: buildPreReadWarmupItems upgrades cached raw glosses using article domain & AI nuancedWords", () => {
  const items = buildPreReadWarmupItems({
    paragraphs: [
      "All documentation lives in the repository so the agent can validate schemas.",
    ],
    pageStart: 0,
    pageEnd: 1,
    dictPhrases: {
      "0": [
        {
          text: "lives in",
          lemma: "live in",
          meaning: "住在工作（或学习）的地方",
          kind: "phrasal-verb",
          source: "oxford",
          start: 18,
          end: 26,
        },
      ],
    },
    dictAdvanced: {
      "0": [
        {
          word: "repository",
          lemma: "repository",
          shortMeaning: "贮藏所",
          start: 31,
          end: 41,
        },
      ],
    },
    savedWordSet: new Set(),
    masteredWordSet: new Set(),
    includeAdvancedWords: true,
  });

  const repo = items.find((i) => i.key === "repository");
  const livesIn = items.find((i) => i.key === "live in");
  assert.equal(repo?.meaning, "代码仓库；仓库");
  assert.equal(livesIn?.meaning, "位于；存放在");
});

test("Phase 48: ReaderView warmup uses Apple 2-column hairline ledger and uniform h-7 guide bar", () => {
  const reader = fs.readFileSync(path.join(ROOT, "src/components/ReaderView.tsx"), "utf8");
  assert.match(reader, /data-warmup-ledger/, "Warmup section uses structured editorial ledger");
  assert.match(reader, /grid grid-cols-1 sm:grid-cols-2 gap-x-8/, "Warmup renders clean 2-column aligned grid");
  assert.doesNotMatch(reader, /max-w-\[140px\] truncate/, "No cramped 140px mid-phrase gloss truncation in warmup");
  assert.match(reader, /inline-flex items-center gap-1\.5 h-7 px-3 rounded-full border/, "Guide action button aligns to h-7 rounded-full hairline craft");
});
