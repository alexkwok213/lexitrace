import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeNextReview,
  describeNextReview,
  describeReviewSchedule,
  type ReviewQuality,
} from "../src/lib/srs";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 23: 4-grade SRS progression maintains monotonic interval ordering", () => {
  const nowMs = Date.UTC(2026, 11, 28, 0, 0, 0);

  // Stage 2 learning card
  const again = computeNextReview(2, false, { quality: "again", reviewCount: 3, nowMs });
  const hard = computeNextReview(2, true, { quality: "hard", reviewCount: 3, nowMs });
  const good = computeNextReview(2, true, { quality: "good", reviewCount: 3, nowMs });
  const easy = computeNextReview(2, true, { quality: "easy", reviewCount: 3, nowMs });

  assert.equal(again.srsStage, 0);
  assert.equal(again.intervalDays, 1);
  assert.ok(again.intervalDays <= hard.intervalDays);
  assert.ok(hard.intervalDays < good.intervalDays);
  assert.ok(good.intervalDays < easy.intervalDays);
  assert.equal(easy.srsStage, 4);

  // Mature stage 4 soft lapse preserves stage 2 instead of resetting to 0
  const matureLapse = computeNextReview(4, false, { quality: "again", reviewCount: 6, nowMs });
  assert.equal(matureLapse.srsStage, 2);
  assert.equal(matureLapse.status, "learning");

  // describeNextReview labels reflect quality options
  const qualities: ReviewQuality[] = ["again", "hard", "good", "easy"];
  const labels = qualities.map((q) =>
    describeNextReview(2, q !== "again", { quality: q, reviewCount: 3, nowMs })
  );
  assert.equal(labels[0], "明天");
  assert.ok(labels[2].includes("7 天后"));
  assert.ok(labels[3].includes("天后"));
});

test("Phase 23: describeReviewSchedule formats due, tomorrow, and future schedules", () => {
  const nowMs = Date.UTC(2026, 11, 28, 12, 0, 0);
  const DAY = 24 * 60 * 60 * 1000;

  assert.equal(
    describeReviewSchedule(new Date(nowMs - 60_000).toISOString(), "learning", nowMs),
    "今日待复习"
  );
  assert.equal(
    describeReviewSchedule(new Date(nowMs - 60_000).toISOString(), "mastered", nowMs),
    "待复查"
  );
  assert.equal(
    describeReviewSchedule(new Date(nowMs + DAY * 0.5).toISOString(), "learning", nowMs),
    "明天复习"
  );
  assert.equal(
    describeReviewSchedule(new Date(nowMs + DAY * 5).toISOString(), "learning", nowMs),
    "5 天后复习"
  );
});

test("Phase 23: ReviewView wires 4-grade SRS buttons, streak, and undo (Z)", () => {
  const src = readSrc("src/components/ReviewView.tsx");
  assert.ok(src.includes('type ReviewQuality'), "imports ReviewQuality");
  assert.ok(src.includes("handleUndoGrade"), "implements undo handler");
  assert.ok(src.includes('"1": "again"') && src.includes('"4": "easy"'), "maps keys 1-4");
  assert.ok(src.includes('e.key === "z" || e.key === "Z"'), "maps Z undo shortcut");
  assert.ok(src.includes("连对 {streak}"), "renders streak badge");
  assert.ok(src.includes("撤回上一张 (Z)"), "allows undoing from completion screen");
});

test("Phase 23: ReaderPopover displays existing vocab status, schedule, note, and quick jump", () => {
  const src = readSrc("src/components/ReaderPopover.tsx");
  assert.ok(src.includes("existingVocabCard?: VocabCard"), "accepts existingVocabCard prop");
  assert.ok(src.includes("describeReviewSchedule"), "renders next review schedule");
  assert.ok(src.includes("打开词卡"), "provides direct jump to vocab card");
  assert.ok(!src.includes("hover:bg-black/"), "remains dark-mode safe without hover:bg-black/*");
});

test("Phase 23: ReaderView wires lineSpacing, autoSpeakOnLookup, J/K/A/V shortcuts, and remaining time", () => {
  const src = readSrc("src/components/ReaderView.tsx");
  assert.ok(src.includes("lexitrace.lineSpacing"), "persists lineSpacing");
  assert.ok(src.includes("lexitrace.autoSpeakOnLookup"), "persists autoSpeakOnLookup");
  assert.ok(src.includes('key === "j" || key === "k"'), "supports J/K paragraph stepping");
  assert.ok(src.includes('key === "a" && popup'), "supports A save shortcut");
  assert.ok(src.includes('key === "v" && popup'), "supports V pronounce shortcut");
  assert.ok(src.includes("剩约 {remainingMinutes} 分钟"), "shows remaining reading time in footer");
  assert.ok(src.includes("existingVocabCard={existingVocabCard}"), "passes existingVocabCard to ReaderPopover");
});
