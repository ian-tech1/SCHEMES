const GENERATION_POLL_DELAYS_MS = [350, 600, 900, 1300, 1800, 2400] as const;

/** Check rapidly for quick generations, then reduce status traffic over time. */
export function generationPollDelay(pollIndex: number): number {
  const index = Number.isFinite(pollIndex) ? Math.max(0, Math.floor(pollIndex)) : 0;
  return GENERATION_POLL_DELAYS_MS[Math.min(index, GENERATION_POLL_DELAYS_MS.length - 1)];
}
