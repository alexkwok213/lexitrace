import test from "node:test";
import assert from "node:assert/strict";
import {
  applyManualVocabStatus,
  describeReviewSchedule,
  isDueForReview,
  SRS_INTERVAL_DAYS,
} from "../src/lib/srs";
import {
  pickOxfordAccentAudio,
  resolveDefaultVocabDetailTab,
} from "../src/lib/oxford-ui";

test("applyManualVocabStatus keeps manual mastery status aligned with SRS review schedule", () => {
  const now = Date.parse("2026-12-27T14:00:00.000Z");

  const mastered = applyManualVocabStatus(0, "mastered", now);
  assert.equal(mastered.status, "mastered");
  assert.equal(mastered.srsStage, SRS_INTERVAL_DAYS.length);
  assert.equal(Date.parse(mastered.nextReviewAt) - now, 30 * 24 * 60 * 60 * 1000);
  assert.equal(isDueForReview(mastered.nextReviewAt), false);
  assert.equal(describeReviewSchedule(mastered.nextReviewAt, mastered.status, now), "30 天后复习");

  const learning = applyManualVocabStatus(0, "learning", now);
  assert.equal(learning.status, "learning");
  assert.equal(learning.srsStage, 1);
  assert.equal(describeReviewSchedule(learning.nextReviewAt, learning.status, now), "明天复习");

  const fresh = applyManualVocabStatus(4, "new", now);
  assert.equal(fresh.status, "new");
  assert.equal(fresh.srsStage, 0);
  assert.equal(describeReviewSchedule(fresh.nextReviewAt, fresh.status, now), "今日待复习");
});

test("pickOxfordAccentAudio separates UK and US Oxford recordings cleanly", () => {
  const picked = pickOxfordAccentAudio([
    "oald10/h/harness__gb_1.mp3",
    "oald10/h/harness__us_1.mp3",
    "oald10/h/harness__gb_2.mp3",
  ]);
  assert.equal(picked.uk, "oald10/h/harness__gb_1.mp3");
  assert.equal(picked.us, "oald10/h/harness__us_1.mp3");
  assert.equal(picked.fallback, "oald10/h/harness__gb_1.mp3");
  assert.deepEqual(pickOxfordAccentAudio(undefined), {});
});

test("resolveDefaultVocabDetailTab sends unindexed phrases straight to context while words open dictionary", () => {
  assert.equal(resolveDefaultVocabDetailTab(true, false, true), "context");
  assert.equal(resolveDefaultVocabDetailTab(true, true, true), "dict");
  assert.equal(resolveDefaultVocabDetailTab(true, false, false), "dict");
  assert.equal(resolveDefaultVocabDetailTab(false, false, true), "dict");
});
