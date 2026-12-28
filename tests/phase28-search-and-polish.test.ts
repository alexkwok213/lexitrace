import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { searchKnowledgeBase } from "../src/lib/global-search";
import type { KnowledgeState } from "../src/lib/types";

const ROOT = path.resolve(import.meta.dirname, "..");

test("searchKnowledgeBase indexes Guide mode phrases, nuancedWords, and structures", () => {
  const state: KnowledgeState = {
    documents: [
      {
        id: "doc-1",
        title: "Systems Engineering Essays",
        kind: "article",
        bookmarked: false,
        tags: [],
        status: "reading",
        paragraphs: ["Not only did they turn the offer down, they also tabled the proposal."],
        createdAt: "2026-12-28T00:00:00Z",
        updatedAt: "2026-12-28T00:00:00Z",
        studyGuide: {
          paragraphAnnotations: {
            "0": {
              phrases: [
                { text: "turn the offer down", lemma: "turn down", meaning: "拒绝提议", source: "oxford" },
              ],
              nuancedWords: [
                { word: "table", commonMeaning: "桌子", contextMeaning: "搁置提案" },
              ],
              structures: [
                {
                  sentence: "Not only did they turn the offer down, they also tabled the proposal.",
                  pattern: "部分倒装",
                  breakdown: "Not only 置句首引发部分倒装。",
                },
              ],
            },
          },
        },
      },
    ],
    highlights: [],
    vocabCards: [],
    concepts: [],
    cornellNotes: [],
    chatsByDoc: {},
    lookupHistory: [],
    readingProgress: {},
    customSkills: [],
    settings: {
      provider: "openai-compatible",
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
    },
  };

  const phraseHits = searchKnowledgeBase(state, "拒绝提议");
  assert.ok(phraseHits.some((h) => h.id.startsWith("guide-phrase:") && h.paragraphIndex === 0));

  const nuancedHits = searchKnowledgeBase(state, "搁置提案");
  assert.ok(nuancedHits.some((h) => h.id.startsWith("guide-nuanced:") && h.paragraphIndex === 0));

  const structHits = searchKnowledgeBase(state, "部分倒装");
  assert.ok(structHits.some((h) => h.id.startsWith("guide-struct:") && h.paragraphIndex === 0));
});

test("Phase 28 source polish checks across GuideAnnotationBlock, SentencesView, and ConceptsNotesView", () => {
  const blockSrc = fs.readFileSync(path.join(ROOT, "src/components/GuideAnnotationBlock.tsx"), "utf8");
  const sentencesSrc = fs.readFileSync(path.join(ROOT, "src/components/SentencesView.tsx"), "utf8");
  const notesSrc = fs.readFileSync(path.join(ROOT, "src/components/ConceptsNotesView.tsx"), "utf8");

  assert.ok(blockSrc.includes("照此句型写一句英文并获取 AI 点评"), "Any structure card can open imitation coach");
  assert.ok(sentencesSrc.includes("全部揭示"), "SentencesView supports reveal-all toggle in recall mode");
  assert.ok(sentencesSrc.includes("0.7×"), "SentencesView supports 0.7x slow shadowing");
  assert.ok(notesSrc.includes("复制 MD"), "CornellNotesView supports one-click Markdown copy");
});
