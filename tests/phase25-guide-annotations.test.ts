import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  isTrivialNonPhrase,
  lookupBuiltinPhrase,
  resolveNonOverlappingPhrases,
  scanParagraphForPhrases,
  findPhraseSpanInParagraph,
  sanitizeGuideAnnotations,
  mergeParagraphGuideAnnotations,
  phraseKindLabel,
} from "../src/lib/guide-annotations";
import { buildParagraphSegments } from "../src/lib/paragraph-spans";
import type { GuidePhraseAnnotation } from "../src/lib/types";

const ROOT = path.resolve(process.cwd());

test("isTrivialNonPhrase filters function-word noise while keeping real phrases", () => {
  assert.equal(isTrivialNonPhrase("in the"), true);
  assert.equal(isTrivialNonPhrase("of the"), true);
  assert.equal(isTrivialNonPhrase("the model"), true);
  assert.equal(isTrivialNonPhrase("to a"), true);
  assert.equal(isTrivialNonPhrase("turn out"), false);
  assert.equal(isTrivialNonPhrase("in contrast"), false);
  assert.equal(isTrivialNonPhrase("come up with"), false);
});

test("scanParagraphForPhrases detects inflected phrasal verbs, idioms, and discourse markers", () => {
  const para =
    "The experiment turned out to be a breakthrough. In contrast, earlier trials took place slowly, yet the team kept coming up with new ideas.";
  const found = scanParagraphForPhrases(para, lookupBuiltinPhrase);

  const texts = found.map((p) => p.text.toLowerCase());
  assert.ok(texts.includes("turned out"), `expected 'turned out' in ${JSON.stringify(texts)}`);
  assert.ok(texts.includes("in contrast"), `expected 'in contrast' in ${JSON.stringify(texts)}`);
  assert.ok(texts.includes("took place"), `expected 'took place' in ${JSON.stringify(texts)}`);
  assert.ok(
    texts.includes("coming up with"),
    `expected 'coming up with' in ${JSON.stringify(texts)}`
  );

  // Offsets must slice back to exact paragraph text
  for (const item of found) {
    assert.equal(typeof item.start, "number");
    assert.equal(typeof item.end, "number");
    assert.equal(para.slice(item.start!, item.end!), item.text);
  }
});

test("resolveNonOverlappingPhrases prefers longer spans and priority oxford > ai > dict", () => {
  const candidates: GuidePhraseAnnotation[] = [
    { text: "come up", meaning: "出现", source: "dict", start: 0, end: 7 },
    { text: "come up with", meaning: "想出；提出", source: "dict", start: 0, end: 12 },
    { text: "turn out", meaning: "结果是(词典)", source: "dict", start: 20, end: 28 },
    { text: "turn out", meaning: "结果是(牛津)", source: "oxford", start: 20, end: 28 },
    { text: "turn out", meaning: "结果是(AI)", source: "ai", start: 20, end: 28 },
  ];
  const resolved = resolveNonOverlappingPhrases(candidates);
  assert.equal(resolved.length, 2);
  assert.equal(resolved[0].text, "come up with");
  assert.equal(resolved[1].text, "turn out");
  assert.equal(resolved[1].source, "oxford");
});

test("sanitizeGuideAnnotations keeps grounded phrases & structures and drops hallucinations", () => {
  const paragraphs = new Map<number, string>([
    [
      0,
      "Not only did the model scale well, but it also carried out complex reasoning in practice.",
    ],
  ]);
  const raw = {
    "0": {
      phrases: [
        { text: "carried out", lemma: "carry out", meaning: "执行；开展", kind: "phrasal-verb" },
        { text: "nonexistent idiom", meaning: "幻觉词组", kind: "idiom" },
      ],
      structures: [
        {
          sentence:
            "Not only did the model scale well, but it also carried out complex reasoning in practice.",
          pattern: "Not only... but also 部分倒装",
          skeleton: "the model scaled well and carried out reasoning",
          breakdown: "Not only 置于句首引发助动词 did 提前倒装，强调模型在扩展与推理两方面的双重优势。",
        },
        {
          sentence: "",
          pattern: "空句应被丢弃",
          breakdown: "invalid",
        },
      ],
    },
  };

  const sanitized = sanitizeGuideAnnotations(raw, paragraphs);
  const ann0 = sanitized["0"];
  assert.ok(ann0);
  assert.equal(ann0.phrases?.length, 1);
  assert.equal(ann0.phrases?.[0].text, "carried out");
  assert.equal(ann0.phrases?.[0].source, "ai");
  assert.equal(ann0.structures?.length, 1);
  assert.equal(ann0.structures?.[0].pattern, "Not only... but also 部分倒装");
});

test("mergeParagraphGuideAnnotations merges oxford/dict phrases with AI phrases & structures", () => {
  const para = "In the long run, teams that figure out reliable workflows tend to stand out.";
  const dictPhrases: GuidePhraseAnnotation[] = [
    {
      text: "In the long run",
      lemma: "in the long run",
      meaning: "从长远来看",
      kind: "idiom",
      source: "oxford",
      start: 0,
      end: 15,
    },
  ];
  const aiAnn = {
    phrases: [
      {
        text: "In the long run",
        meaning: "长期而言(AI)",
        kind: "idiom" as const,
        source: "ai" as const,
      },
      {
        text: "figure out",
        meaning: "弄清楚；想出",
        kind: "phrasal-verb" as const,
        source: "ai" as const,
      },
    ],
    structures: [
      {
        sentence: para,
        pattern: "定语从句",
        skeleton: "teams tend to stand out",
        breakdown: "that figure out reliable workflows 修饰 teams。",
      },
    ],
  };

  const merged = mergeParagraphGuideAnnotations(para, dictPhrases, aiAnn);
  assert.equal(merged.phrases.length, 2);
  // Oxford takes precedence over AI on overlapping span
  assert.equal(merged.phrases[0].text, "In the long run");
  assert.equal(merged.phrases[0].source, "oxford");
  // AI non-overlapping phrase is preserved with resolved offsets
  assert.equal(merged.phrases[1].text, "figure out");
  assert.equal(merged.phrases[1].source, "ai");
  assert.equal(para.slice(merged.phrases[1].start!, merged.phrases[1].end!), "figure out");
  // Structures preserved
  assert.equal(merged.structures.length, 1);
});

test("buildParagraphSegments attaches guidePhrase across multi-word tokens and inter-word spaces", () => {
  const para = "She came up with a brilliant plan.";
  const span = findPhraseSpanInParagraph(para, "came up with");
  assert.ok(span);
  const gp: GuidePhraseAnnotation = {
    text: span.exactText,
    lemma: "come up with",
    meaning: "想出；提出",
    kind: "phrasal-verb",
    source: "oxford",
    start: span.start,
    end: span.end,
  };

  const segments = buildParagraphSegments(para, {
    sentenceHighlights: [],
    wordHighlights: [],
    guidePhrases: [gp],
    showMarks: true,
  });

  const allTokens = segments.flatMap((s) => s.tokens);
  const phraseTokens = allTokens.filter((t) => Boolean(t.guidePhrase));
  assert.equal(
    phraseTokens.map((t) => t.text).join(""),
    "came up with",
    "guidePhrase tokens should cover words and spaces inside the phrase"
  );
  const outsideWord = allTokens.find((t) => t.text === "brilliant");
  assert.equal(outsideWord?.guidePhrase, undefined);
});

test("phraseKindLabel returns Chinese labels for all phrase kinds", () => {
  assert.equal(phraseKindLabel("phrasal-verb"), "短语动词");
  assert.equal(phraseKindLabel("idiom"), "习语");
  assert.equal(phraseKindLabel("collocation"), "固定搭配");
  assert.equal(phraseKindLabel("phrase"), "词组");
});

test("Phase 25 wiring exists across API routes, HKOUP, CSS, and ReaderView", () => {
  const phrasesRoute = fs.readFileSync(
    path.join(ROOT, "src/app/api/dictionary/phrases/route.ts"),
    "utf8"
  );
  assert.match(phrasesRoute, /lookupHkoupPhraseBrief/);
  assert.match(phrasesRoute, /scanParagraphForPhrases/);
  assert.match(phrasesRoute, /checkRateLimit/);

  const aiRoute = fs.readFileSync(path.join(ROOT, "src/app/api/ai/route.ts"), "utf8");
  assert.match(aiRoute, /paragraphAnnotations/);
  assert.match(aiRoute, /sanitizeGuideAnnotations/);

  const hkoup = fs.readFileSync(path.join(ROOT, "src/lib/hkoup.ts"), "utf8");
  assert.match(hkoup, /export function lookupHkoupPhraseBrief/);

  const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
  assert.match(css, /\.guide-phrase-mark/);

  const readerView = fs.readFileSync(
    path.join(ROOT, "src/components/ReaderView.tsx"),
    "utf8"
  );
  assert.match(readerView, /\/api\/dictionary\/phrases/);
  assert.match(readerView, /mergeParagraphGuideAnnotations/);
  assert.match(readerView, /saveGuidePhraseToVocab/);
  assert.match(readerView, /saveGuideStructureToSentences/);
  assert.match(readerView, /词组与句式/);
});
