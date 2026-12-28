export const SRS_INTERVAL_DAYS = [1, 3, 7, 14, 30];

export type ReviewQuality = "again" | "hard" | "good" | "easy";

export interface ComputeNextReviewOptions {
  /** Total prior review count for adaptive post-mastery SM-2/FSRS-lite interval scaling. */
  reviewCount?: number;
  /** Optional 4-grade quality signal (defaults to "good" when remembered, "again" when forgotten). */
  quality?: ReviewQuality;
  /** Reference timestamp in ms (defaults to Date.now()). */
  nowMs?: number;
}

/**
 * Adaptive SM-2 / FSRS-lite spaced repetition scheduler.
 * - Backward compatible with `(currentStage, remembered)` two-arg callers.
 * - Mature cards (stage >= 3) step back smoothly on lapse (`stage - 2`) instead of harsh zero-reset.
 * - Mastered cards (stage >= 5) expand intervals smoothly with `30 * 1.5^extra` (capped at 180 days).
 * - Supports optional 4-grade `"again" | "hard" | "good" | "easy"` ratings.
 */
export function computeNextReview(
  currentStage: number,
  remembered: boolean,
  options?: ComputeNextReviewOptions
) {
  const stage = Math.max(0, Math.floor(Number.isFinite(currentStage) ? currentStage : 0));
  const quality: ReviewQuality = options?.quality ?? (remembered ? "good" : "again");
  const reviewCount = Math.max(0, Math.floor(options?.reviewCount ?? 0));
  const nowMs = options?.nowMs ?? Date.now();
  const maxStage = SRS_INTERVAL_DAYS.length;

  let nextStage: number;
  let days: number;

  if (quality === "again" || !remembered) {
    // Soft lapse: mature cards drop 2 stages (preserving partial stability); new/early cards reset to 0.
    nextStage = stage >= 3 ? Math.max(1, stage - 2) : 0;
    days = 1;
  } else if (quality === "hard") {
    nextStage = Math.min(Math.max(1, stage), maxStage);
    const base = SRS_INTERVAL_DAYS[Math.min(nextStage - 1, maxStage - 1)] ?? 1;
    days = Math.max(1, Math.round(base * 0.6));
  } else if (quality === "easy") {
    nextStage = Math.min(stage + 2, maxStage);
    const base = SRS_INTERVAL_DAYS[Math.min(nextStage - 1, maxStage - 1)] ?? 3;
    const extraReviews = Math.max(0, reviewCount - maxStage + 1);
    days =
      stage >= maxStage
        ? Math.min(180, Math.round(30 * Math.pow(1.6, extraReviews)))
        : Math.min(180, Math.round(base * 1.35));
  } else {
    // "good"
    nextStage = Math.min(stage + 1, maxStage);
    if (stage >= maxStage) {
      const extraReviews = Math.max(1, reviewCount - maxStage + 1);
      days = Math.min(180, Math.round(30 * Math.pow(1.5, extraReviews)));
    } else {
      days = SRS_INTERVAL_DAYS[Math.min(nextStage - 1, maxStage - 1)] ?? 1;
    }
  }

  const nextDate = new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
  const status: "new" | "learning" | "mastered" =
    nextStage >= maxStage ? "mastered" : nextStage > 0 ? "learning" : "new";

  return { srsStage: nextStage, nextReviewAt: nextDate, status, intervalDays: days };
}

/** Human-readable next interval label without mutating the card. */
export function describeNextReview(
  currentStage: number,
  remembered: boolean,
  options?: ComputeNextReviewOptions
): string {
  const res = computeNextReview(currentStage, remembered, options);
  if (!remembered || options?.quality === "again") return "明天";
  if (res.status === "mastered") {
    return `已掌握 · ${res.intervalDays} 天后`;
  }
  return res.intervalDays === 1 ? "明天" : `${res.intervalDays} 天后`;
}

export function isDueForReview(nextReviewAt: string): boolean {
  return new Date(nextReviewAt).getTime() <= Date.now();
}

/**
 * Keeps manual mastery overrides in VocabView strictly consistent with ReviewView's SRS schedule,
 * so marking a card "mastered" never immediately pops back up in due review.
 */
export function applyManualVocabStatus(
  currentStage: number,
  nextStatus: "new" | "learning" | "mastered",
  nowMs = Date.now()
): { status: "new" | "learning" | "mastered"; srsStage: number; nextReviewAt: string } {
  const DAY_MS = 24 * 60 * 60 * 1000;
  if (nextStatus === "mastered") {
    return {
      status: "mastered",
      srsStage: SRS_INTERVAL_DAYS.length,
      nextReviewAt: new Date(nowMs + 30 * DAY_MS).toISOString(),
    };
  }
  if (nextStatus === "learning") {
    const stage = Math.max(1, Math.min(currentStage || 1, SRS_INTERVAL_DAYS.length - 1));
    return {
      status: "learning",
      srsStage: stage,
      nextReviewAt: new Date(nowMs + DAY_MS).toISOString(),
    };
  }
  return {
    status: "new",
    srsStage: 0,
    nextReviewAt: new Date(nowMs).toISOString(),
  };
}

export function describeReviewSchedule(
  nextReviewAt: string,
  status: "new" | "learning" | "mastered",
  nowMs = Date.now()
): string {
  const dueMs = new Date(nextReviewAt).getTime();
  if (!Number.isFinite(dueMs) || dueMs <= nowMs) {
    return status === "mastered" ? "待复查" : "今日待复习";
  }
  const diffDays = Math.max(1, Math.ceil((dueMs - nowMs) / (24 * 60 * 60 * 1000)));
  if (diffDays === 1) return "明天复习";
  return `${diffDays} 天后复习`;
}
