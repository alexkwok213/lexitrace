import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  chunkSentence,
  detectRuleStructures,
  discourseKindLabel,
  formatChunkedSentence,
  guideStyleLabel,
  guideVocabLevelLabel,
  isWordAboveVocabLevel,
  mergeParagraphGuideAnnotations,
  sanitizeGuideAnnotations,
  scanDiscourseMarkers,
  scanParagraphForPhrases,
} from "../src/lib/guide-annotations";
import { buildParagraphSegments } from "../src/lib/paragraph-spans";
import {
  exportArticleToObsidianMarkdown,
  exportArticleToPrintableHtml,
} from "../src/lib/knowledge-export";
import type { DocumentItem } from "../src/lib/types";

const ROOT = path.resolve(import.meta.dirname, "..");

test("Track A: separable phrasal verbs are detected with intervening object words", () => {
  const para = "She decided to turn the generous offer down, even though we tried to figure it out together.";
  const mockDict: Record<string, { lemma: string; meaning: string }> = {
    "turn down": { lemma: "turn down", meaning: "拒绝" },
    "figure out": { lemma: "figure out", meaning: "弄清楚" },
  };
  const found = scanParagraphForPhrases(para, (candidates) => {
    for (const c of candidates) {
      const hit = mockDict[c.toLowerCase()];
      if (hit) return { headword: hit.lemma, meaning: hit.meaning, source: "oxford", kind: "phrasal-verb" };
    }
    return null;
  });
  const turnDown = found.find((p) => p.lemma === "turn down");
  const figureOut = found.find((p) => p.lemma === "figure out");
  assert.ok(turnDown, "should detect separable 'turn the generous offer down'");
  assert.equal(turnDown?.separable, true);
  assert.equal(turnDown?.text.toLowerCase(), "turn the generous offer down");
  assert.ok(figureOut, "should detect separable 'figure it out'");
  assert.equal(figureOut?.separable, true);
});

test("Track A: scanDiscourseMarkers classifies logical connectors accurately", () => {
  const para = "However, the experiment failed. Therefore, we pivoted, although the team remained optimistic. In short, speed won.";
  const markers = scanDiscourseMarkers(para);
  const kinds = new Set(markers.map((m) => m.kind));
  assert.ok(kinds.has("contrast"), "should detect However as contrast");
  assert.ok(kinds.has("cause"), "should detect Therefore as cause");
  assert.ok(kinds.has("concession"), "should detect although as concession");
  assert.ok(kinds.has("summary"), "should detect In short as summary");
  assert.equal(discourseKindLabel("contrast"), "转折");
  assert.equal(discourseKindLabel("cause"), "因果");
});

test("Track A: detectRuleStructures catches inversion, omitted-if subjunctive, em-dash, and long sentences", () => {
  const para =
    "Not only did the model generalize across benchmarks, it also cut latency in half. " +
    "Had we waited another quarter, the entire market — already crowded with well-funded startups — would have closed. " +
    "When engineers design systems that must survive unpredictable spikes in traffic while preserving strict consistency guarantees across geographically distributed clusters, they inevitably confront fundamental trade-offs that cannot be wished away by clever abstractions.";
  const rules = detectRuleStructures(para);
  assert.ok(rules.length >= 2, "should detect at least 2 rule-based structures");
  assert.ok(rules.every((r) => r.source === "rule"));
  assert.ok(
    rules.some((r) => r.pattern.includes("倒装")),
    "should detect negative-front inversion"
  );
  assert.ok(
    rules.some((r) => r.pattern.includes("虚拟") || r.pattern.includes("插入语") || r.pattern.includes("长难句")),
    "should detect subjunctive / insertion / long sentence"
  );
});

test("Track A: chunkSentence splits long sentences into readable sense groups", () => {
  const sent = "Although the prototype worked well in the lab, deploying it to production required rewriting the storage layer.";
  const chunks = chunkSentence(sent);
  assert.ok(chunks.length >= 2, "should split into multiple sense groups");
  const formatted = formatChunkedSentence(sent);
  assert.ok(formatted.includes(" / "), "formatted chunked sentence should include ' / ' separators");
});

test("Track A: isWordAboveVocabLevel filters by ECDICT tags & Collins stars", () => {
  assert.equal(isWordAboveVocabLevel(["zk", "gk", "cet4"], 5, true, "cet6"), false);
  assert.equal(isWordAboveVocabLevel(["cet6", "ielts"], 2, false, "cet4"), true);
  assert.equal(isWordAboveVocabLevel(["gre"], 1, false, "ielts"), true);
  assert.equal(isWordAboveVocabLevel(["gre"], 1, false, "off"), false);
  assert.equal(isWordAboveVocabLevel([], 2, false, "collins2"), true);
  assert.equal(isWordAboveVocabLevel([], 4, true, "collins2"), false);
  assert.equal(guideVocabLevelLabel("cet6"), "六级以上");
  assert.equal(guideStyleLabel("writing"), "写作仿写");
});

test("Track B: sanitizeGuideAnnotations preserves X-Ray segments, nuancedWords, discourseRole, subtext, references, imitation, and quiz", () => {
  const para = "Only when teams pay down debt does velocity recover. They had to table it before it could pay off.";
  const raw = {
    "0": {
      discourseRole: "立论",
      subtext: "作者借医疗隐喻暗示技术债的累积风险。",
      phrases: [{ text: "pay off", meaning: "取得回报", kind: "phrasal-verb" }],
      nuancedWords: [
        { word: "table", commonMeaning: "桌子", contextMeaning: "搁置（提案）", note: "美式议会用法" },
      ],
      references: [{ pronoun: "it", refersTo: "the legacy architecture" }],
      structures: [
        {
          sentence: "Only when teams pay down debt does velocity recover.",
          pattern: "部分倒装",
          skeleton: "velocity does recover",
          breakdown: "Only + 状语从句置句首引发部分倒装。",
          imitation: "Only when [条件] does [主语] [动词原形].",
          segments: [
            { text: "Only when teams pay down debt", role: "modifier" },
            { text: "does velocity recover.", role: "core" },
          ],
        },
      ],
      quiz: {
        question: "本段中 table 一词最贴近以下哪种含义？",
        options: ["摆上桌面讨论", "暂时搁置提案", "绘制数据表格"],
        answerIndex: 1,
        explanation: "美式英语中 table a motion 指搁置议案。",
      },
    },
  };
  const clean = sanitizeGuideAnnotations(raw, new Map([[0, para]]), "intensive");
  const p0 = clean["0"];
  assert.ok(p0, "should preserve sanitized paragraph 0");
  assert.equal(p0.discourseRole, "立论");
  assert.equal(p0.subtext, "作者借医疗隐喻暗示技术债的累积风险。");
  assert.equal(p0.nuancedWords?.length, 1);
  assert.equal(p0.references?.length, 1);
  assert.equal(p0.structures?.[0]?.segments?.length, 2);
  assert.equal(p0.structures?.[0]?.imitation, "Only when [条件] does [主语] [动词原形].");
  assert.equal(p0.quiz?.answerIndex, 1);
});

test("mergeParagraphGuideAnnotations merges rule structures when includeRuleStructures is true", () => {
  const para = "Not only did they turn the offer down, they also built a rival product.";
  const merged = mergeParagraphGuideAnnotations(para, undefined, undefined, {
    includeRuleStructures: true,
  });
  assert.ok(merged.structures.length >= 1, "should include rule-based structure");
  assert.equal(merged.structures[0].source, "rule");
});

test("buildParagraphSegments attaches discourseMarkers and advancedWords onto word tokens", () => {
  const para = "However, the ubiquitous algorithm failed.";
  const discourseMarkers = scanDiscourseMarkers(para);
  const startUb = para.indexOf("ubiquitous");
  const segments = buildParagraphSegments(para, {
    sentenceHighlights: [],
    wordHighlights: [],
    discourseMarkers,
    advancedWords: [
      {
        word: "ubiquitous",
        lemma: "ubiquitous",
        start: startUb,
        end: startUb + "ubiquitous".length,
        shortMeaning: "无处不在的",
      },
    ],
  });
  const tokens = segments.flatMap((s) => s.tokens);
  const howeverTok = tokens.find((t) => t.cleanWord === "however");
  const ubTok = tokens.find((t) => t.cleanWord === "ubiquitous");
  assert.equal(howeverTok?.discourseMarker?.kind, "contrast");
  assert.equal(ubTok?.advancedWord?.shortMeaning, "无处不在的");
});

test("knowledge-export includes Guide phrases, nuancedWords, and structures in Obsidian MD and Printable HTML", () => {
  const doc: DocumentItem = {
    id: "doc-guide-test",
    title: "Test Guide Export",
    kind: "article",
    bookmarked: false,
    tags: [],
    paragraphs: ["However, they decided to turn the offer down."],
    status: "reading",
    createdAt: "2026-12-28T00:00:00Z",
    updatedAt: "2026-12-28T00:00:00Z",
    studyGuide: {
      paragraphAnnotations: {
        "0": {
          discourseRole: "转折",
          phrases: [{ text: "turn the offer down", lemma: "turn down", meaning: "拒绝提议", source: "oxford" }],
          nuancedWords: [{ word: "offer", commonMeaning: "提供", contextMeaning: "收购要约" }],
          structures: [
            {
              sentence: "However, they decided to turn the offer down.",
              pattern: "转折句",
              skeleton: "they decided to turn down the offer",
              breakdown: "副词 However 引导转折。",
              imitation: "However, [主语] decided to [动作].",
            },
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
  assert.ok(md.includes("## 讲解模式：词组与句式拆解"));
  assert.ok(md.includes("[[turn the offer down]]"));
  assert.ok(md.includes("收购要约"));
  assert.ok(md.includes("仿写模板"));

  const html = exportArticleToPrintableHtml({
    doc,
    highlights: [],
    vocabCards: [],
  });
  assert.ok(html.includes("讲解模式：词组与句式拆解"));
  assert.ok(html.includes("turn the offer down"));
  assert.ok(html.includes("仿写模板"));
});

test("Phase 26 source-wiring verification across ReaderView, GuideAnnotationBlock, APIs, and CSS", () => {
  const readerSrc = fs.readFileSync(path.join(ROOT, "src/components/ReaderView.tsx"), "utf8");
  const blockSrc = fs.readFileSync(path.join(ROOT, "src/components/GuideAnnotationBlock.tsx"), "utf8");
  const aiRouteSrc = fs.readFileSync(path.join(ROOT, "src/app/api/ai/route.ts"), "utf8");
  const phraseRouteSrc = fs.readFileSync(path.join(ROOT, "src/app/api/dictionary/phrases/route.ts"), "utf8");
  const cssSrc = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");

  assert.ok(readerSrc.includes("<GuideAnnotationBlock"), "ReaderView renders GuideAnnotationBlock");
  assert.ok(readerSrc.includes("guide-paragraph"), "ReaderView calls single-paragraph AI guide action");
  assert.ok(readerSrc.includes("本页词组与超纲词汇总"), "ReaderView includes Guide footer summary");
  assert.ok(readerSrc.includes("批量加入单词本"), "ReaderView includes batch add to vocab");
  assert.ok(blockSrc.includes("只看主干"), "GuideAnnotationBlock supports X-Ray core-only toggle");
  assert.ok(blockSrc.includes("0.7x"), "GuideAnnotationBlock supports 0.7x slow shadowing");
  assert.ok(aiRouteSrc.includes('action === "guide-paragraph"'), "AI route handles guide-paragraph");
  assert.ok(phraseRouteSrc.includes("advancedWordsByParagraph"), "Phrase route returns advancedWordsByParagraph");
  assert.ok(cssSrc.includes(".guide-discourse-contrast"), "globals.css defines discourse highlight styles");
  assert.ok(cssSrc.includes(".guide-inline-gloss"), "globals.css defines inline gloss style");
});
