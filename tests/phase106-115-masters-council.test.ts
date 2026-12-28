import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  applyIntervalFuzz,
  clampEaseFactor,
  computeCardHintLadder,
} from "../src/lib/srs";
import { matchSkeletonAnchors } from "../src/lib/learner-flow";
import {
  escapeYamlString,
  formatPlainQuote,
} from "../src/lib/knowledge-export";
import {
  GLOSS_REVISION,
  resolveContextualGlossWithMeta,
} from "../src/lib/contextual-gloss";
import {
  DICT_CACHE_REVISION,
  clearDictionaryCache,
  fetchDictionaryCached,
  getDictionaryCacheStats,
} from "../src/lib/dict-client-cache";

const ROOT = path.resolve(process.cwd());

test("Phase 111 (Andy Matuschak): applyIntervalFuzz is deterministic and keeps <4d untouched", () => {
  assert.equal(applyIntervalFuzz(1, "card-a"), 1);
  assert.equal(applyIntervalFuzz(3, "card-b"), 3);
  const f1 = applyIntervalFuzz(20, "ephemeral");
  const f2 = applyIntervalFuzz(20, "ephemeral");
  assert.equal(f1, f2);
  assert.ok(f1 >= 19 && f1 <= 21, `expected 19..21, got ${f1}`);
});

test("Phase 111: clampEaseFactor enforces humane floor and caps at 3.0", () => {
  assert.equal(clampEaseFactor(1.1), 1.5);
  assert.equal(clampEaseFactor(1.3, 1.5), 1.5);
  assert.equal(clampEaseFactor(2.456), 2.46);
  assert.equal(clampEaseFactor(4.2), 3.0);
  assert.equal(clampEaseFactor(Number.NaN), 1.5);
});

test("Phase 111: computeCardHintLadder masks without leaking full word", () => {
  const hint = computeCardHintLadder("ephemeral", "adj.");
  assert.equal(hint.initial, "e");
  assert.equal(hint.masked, "e_______l");
  assert.equal(hint.lengthLabel, "9 字母");
  assert.equal(hint.posHint, "adj.");
});

test("Phase 112 (Bret Victor): matchSkeletonAnchors computes 0ms structural overlap", () => {
  const res = matchSkeletonAnchors(
    "Not only ... but also ... undermines stability",
    "Not only does it slow delivery, it also undermines trust"
  );
  assert.equal(res.total, 4); // only, also, undermines, stability
  assert.equal(res.matched, 3);
  assert.ok(res.missingTokens.includes("stability"));
});

test("Phase 114 (Paul Graham): escapeYamlString and formatPlainQuote", () => {
  assert.equal(escapeYamlString('He said "hi"\nnow\\then'), 'He said \\"hi\\" now\\\\then');
  const q = formatPlainQuote("Simplicity is prerequisite for reliability.", "Edsger Dijkstra", "经典名言");
  assert.equal(
    q,
    "“Simplicity is prerequisite for reliability.”\n—— Edsger Dijkstra\n批注：经典名言"
  );
  assert.ok(!q.includes("---"), "plain quote should not contain YAML frontmatter");
});

test("Phase 115 (Marty Cagan): contextual gloss exposes revision, confidence & AI escalation flag", () => {
  assert.ok(GLOSS_REVISION.length > 0);
  const techHit = resolveContextualGlossWithMeta("harness", "马具", "tech");
  assert.equal(techHit.confidence, "domain");
  assert.equal(techHit.shouldEscalateToAI, false);

  const fallbackEmpty = resolveContextualGlossWithMeta(
    "xyzzyunknownterm",
    "",
    "general"
  );
  assert.equal(fallbackEmpty.confidence, "fallback");
  assert.equal(fallbackEmpty.shouldEscalateToAI, true);
});

test("Phase 115: dictionary cache stats track hits, misses, coalesced & activeRevision", async () => {
  clearDictionaryCache();
  let calls = 0;
  const mockFetch = (async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return {
      ok: true,
      json: async () => ({ found: true, word: "focus" }),
    } as Response;
  }) as typeof fetch;

  const [a, b] = await Promise.all([
    fetchDictionaryCached("focus", mockFetch),
    fetchDictionaryCached("focus", mockFetch),
  ]);
  assert.equal(calls, 1);
  assert.deepEqual(a, b);
  await fetchDictionaryCached("focus", mockFetch);

  const stats = getDictionaryCacheStats();
  assert.equal(stats.misses, 1);
  assert.equal(stats.coalesced, 1);
  assert.equal(stats.hits, 1);
  assert.equal(stats.activeRevision, DICT_CACHE_REVISION);
});

test("Phase 106-115 monochrome guard: zero Tailwind dark: or forbidden palette classes in touched components", () => {
  const touched = [
    "src/components/ReaderPopover.tsx",
    "src/components/OxfordEntryPanel.tsx",
    "src/components/ReaderView.tsx",
    "src/components/Sidebar.tsx",
    "src/components/SettingsModal.tsx",
    "src/components/AccountView.tsx",
    "src/components/CloudSyncModal.tsx",
    "src/components/GlobalSearchModal.tsx",
    "src/components/ConfirmDialog.tsx",
    "src/components/WebImport.tsx",
    "src/components/LibraryList.tsx",
    "src/components/HomeDashboardView.tsx",
    "src/components/StudyHistoryView.tsx",
    "src/components/ReviewView.tsx",
    "src/components/VocabView.tsx",
    "src/components/GuideAnnotationBlock.tsx",
    "src/components/ReaderSpeech.tsx",
    "src/components/LandingPage.tsx",
    "src/components/LibraryView.tsx",
    "src/components/WhatsNewView.tsx",
    "src/components/ConceptsNotesView.tsx",
    "src/components/SentencesView.tsx",
    "src/components/AICompanionSidebar.tsx",
    "src/components/ReaderChanges.tsx",
  ];
  const forbidden = /\b(?:dark:(?:bg-|text-|border-|hover:|focus:|ring-|from-|to-|via-|fill-|stroke-|placeholder-|divide-|shadow-)|bg-red-|text-red-|bg-rose-|text-rose-|border-rose-|bg-amber-|text-amber-|border-amber-|bg-emerald-|text-emerald-|border-emerald-)/;
  for (const rel of touched) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const match = src.match(forbidden);
    assert.equal(match, null, `${rel} contains forbidden class: ${match?.[0]}`);
  }
});

test("AI 精讲 reliability: chunked progressive guide + guide-paragraph field alignment", () => {
  const readerSrc = fs.readFileSync(path.join(ROOT, "src/components/ReaderView.tsx"), "utf8");
  const apiSrc = fs.readFileSync(path.join(ROOT, "src/app/api/ai/route.ts"), "utf8");
  const clientSrc = fs.readFileSync(path.join(ROOT, "src/lib/ai-client.ts"), "utf8");

  assert.ok(readerSrc.includes("const BATCH_SIZE = 4;"), "ReaderView chunks study guide into 4-paragraph batches");
  assert.ok(readerSrc.includes("includeOverview: needOverview"), "ReaderView requests overview only when needed");
  assert.ok(readerSrc.includes("setGuideError("), "ReaderView persists inline error banner on failure");
  assert.ok(readerSrc.includes("index: paragraphIndex"), "ReaderView sends aligned index field for guide-paragraph");
  assert.ok(apiSrc.includes("body?.index ?? body?.paragraphIndex"), "AI route accepts both index and paragraphIndex");
  assert.ok(apiSrc.includes("const includeOverview = body?.includeOverview !== false;"), "AI route supports incremental includeOverview");
  assert.ok(clientSrc.includes("rawParts.filter((p) => !p.thought)"), "Gemini client strips thinking parts before JSON extraction");
});

test("extractJsonObject handles <think> tags, markdown fences, trailing commas, and stray braces", async () => {
  const { extractJsonObject } = await import("../src/lib/json-extract");
  const withThink = `<think>Let me format {this} carefully.</think>\n\`\`\`json\n{"zhTitle": "上下文工程现状", "paragraphTranslations": {"0": "第一段",},}\n\`\`\``;
  const parsed = extractJsonObject(withThink);
  assert.ok(parsed);
  assert.equal(parsed.zhTitle, "上下文工程现状");
  assert.deepEqual(parsed.paragraphTranslations, { "0": "第一段" });

  const withNewline = '{"intro": "第一行\n第二行"}';
  const parsedNl = extractJsonObject(withNewline);
  assert.ok(parsedNl);
  assert.equal(parsedNl.intro, "第一行\n第二行");

  const withUnescapedQuotes = '{"zhTitle": "上下文工程", "subtext": "作者用"context engineering"替代"prompt engineering"来强调系统性"}';
  const parsedQ = extractJsonObject(withUnescapedQuotes);
  assert.ok(parsedQ);
  assert.equal(parsedQ.zhTitle, "上下文工程");
  assert.ok(String(parsedQ.subtext).includes("context engineering"));

  const truncated = '```json\n{"zhTitle": "上下文工程现状", "intro": "简明导读", "paragraphTranslations": {"0": "第一段译文", "1": "未写完的半截';
  const parsedTrunc = extractJsonObject(truncated);
  assert.ok(parsedTrunc);
  assert.equal(parsedTrunc.zhTitle, "上下文工程现状");
  assert.deepEqual(parsedTrunc.paragraphTranslations, { "0": "第一段译文" });
});
