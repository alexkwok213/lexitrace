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

export function isDueForReview(nextReviewAt: string): boolean {
  return new Date(nextReviewAt).getTime() <= Date.now();
}
