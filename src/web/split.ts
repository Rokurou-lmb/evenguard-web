/** How much of the width the left side gets, in percent. */
export const DEFAULT_SHARE = 50;
const MIN = 25;
const MAX = 75;
const STEP = 5;

export const clampShare = (share: number) => (Number.isFinite(share) ? Math.min(MAX, Math.max(MIN, share)) : DEFAULT_SHARE);

/** Answers null for a key that does not move the divider. */
export function shareAfterKey(share: number, key: string): number | null {
  if (key === "ArrowLeft") return clampShare(share - STEP);
  if (key === "ArrowRight") return clampShare(share + STEP);
  if (key === "Home") return MIN;
  if (key === "End") return MAX;
  return null;
}
