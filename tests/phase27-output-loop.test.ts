import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { computeArticleReadability } from "../src/lib/reader-stats";

const ROOT = path.resolve(import.meta.dirname, "..");

test("computeArticleReadability classifies comfort, sweet-spot i+1, and challenge zones", () => {
  const easy = computeArticleReadability(
    ["The sun rose early. Birds sang in the trees. We walked to the park and drank warm tea."],
    0
  );
  assert.equal(easy.zone, "comfort");
  assert.equal(easy.zoneLabel, "舒适泛读");
  assert.equal(easy.knownCoveragePct, 100);
  assert.equal(easy.longSentenceCount, 0);

  const sweet = computeArticleReadability(
    [
      "Modern distributed systems require engineers to balance latency, consistency, and fault tolerance across multiple regions while keeping operational overhead manageable for small teams.",
      "Careful observability helps teams detect subtle regressions early.",
    ],
    2
  );
  assert.equal(sweet.zone, "sweet-spot");
  assert.equal(sweet.zoneLabel, "黄金精读 i+1");
  assert.ok(sweet.avgSentenceWords >= 10);

  const hard = computeArticleReadability(
    [
      "Notwithstanding the ostensibly deterministic semantics of transactional isolation levels, pathological contention under skewed workloads precipitates cascading tail-latency amplification across heterogeneous storage shards.",
    ],
    8
  );
  assert.equal(hard.zone, "challenge");
  assert.equal(hard.zoneLabel, "高难挑战");
  assert.ok(hard.knownCoveragePct < 90);
});

test("Phase 27 source wiring: shadowing loop, quick rate cycle, AI imitation coach, and sentence recall mode", () => {
  const speechSrc = fs.readFileSync(path.join(ROOT, "src/components/ReaderSpeech.tsx"), "utf8");
  const aiRouteSrc = fs.readFileSync(path.join(ROOT, "src/app/api/ai/route.ts"), "utf8");
  const blockSrc = fs.readFileSync(path.join(ROOT, "src/components/GuideAnnotationBlock.tsx"), "utf8");
  const readerSrc = fs.readFileSync(path.join(ROOT, "src/components/ReaderView.tsx"), "utf8");
  const sentencesSrc = fs.readFileSync(path.join(ROOT, "src/components/SentencesView.tsx"), "utf8");

  assert.ok(speechSrc.includes("loopParagraph"), "ReaderSpeech supports single-paragraph shadowing loop");
  assert.ok(speechSrc.includes("cycleRate"), "ReaderSpeech supports one-click quick rate cycling");
  assert.ok(aiRouteSrc.includes('action === "check-imitation"'), "AI route handles check-imitation");
  assert.ok(blockSrc.includes("仿写练一句"), "GuideAnnotationBlock includes interactive imitation coach");
  assert.ok(blockSrc.includes("收藏润色句"), "GuideAnnotationBlock allows saving polished imitation");
  assert.ok(readerSrc.includes("computeArticleReadability"), "ReaderView renders i+1 readability badge");
  assert.ok(readerSrc.includes("check-imitation"), "ReaderView wires onCheckImitation to /api/ai");
  assert.ok(sentencesSrc.includes("recallMode"), "SentencesView supports active recall masking");
  assert.ok(sentencesSrc.includes("点击揭示英文原句"), "SentencesView masks English in hide-en mode");
  assert.ok(sentencesSrc.includes("点击揭示译文"), "SentencesView masks Chinese in hide-zh mode");
});
