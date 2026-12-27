export const SRS_INTERVAL_DAYS = [1, 3, 7, 14, 30];

export function computeNextReview(currentStage: number, remembered: boolean) {
  const nextStage = remembered
    ? Math.min(currentStage + 1, SRS_INTERVAL_DAYS.length)
    : 0;
  const days = remembered
    ? SRS_INTERVAL_DAYS[Math.min(nextStage - 1, SRS_INTERVAL_DAYS.length - 1)] ?? 1
    : 1;
  const nextDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  const status: "new" | "learning" | "mastered" =
    nextStage >= SRS_INTERVAL_DAYS.length
      ? "mastered"
      : nextStage > 0
      ? "learning"
      : "new";

  return { srsStage: nextStage, nextReviewAt: nextDate, status };
}

/** Human-readable next interval label without mutating the card. */
export function describeNextReview(currentStage: number, remembered: boolean): string {
  if (!remembered) return "明天";
  const nextStage = Math.min(currentStage + 1, SRS_INTERVAL_DAYS.length);
  if (nextStage >= SRS_INTERVAL_DAYS.length) {
    return "已掌握 · 30 天后";
  }
  const days = SRS_INTERVAL_DAYS[Math.max(0, nextStage - 1)] ?? 1;
  return days === 1 ? "明天" : `${days} 天后`;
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
