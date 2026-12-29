// Auth guard loop-breaker (lesson from the kiwanjandege redirect loop):
// ONE guard decision, and after repeated bounces land on sign-in with a
// visible message instead of cycling / <-> /portal forever. Pure + tested.

export interface BounceState {
  count: number;
  firstAt: number;
}

export const MAX_BOUNCES = 3;
export const BOUNCE_WINDOW_MS = 10_000;

/** Record one guard redirect; returns whether the loop-breaker trips. */
export function recordBounce(
  prev: BounceState | null,
  now: number,
): { state: BounceState; tripped: boolean } {
  if (!prev || now - prev.firstAt > BOUNCE_WINDOW_MS) {
    return { state: { count: 1, firstAt: now }, tripped: false };
  }
  const state = { count: prev.count + 1, firstAt: prev.firstAt };
  return { state, tripped: state.count > MAX_BOUNCES };
}

const KEY = "schemes:guard-bounces";

export function guardRedirectAllowed(now = Date.now()): boolean {
  try {
    const raw = sessionStorage.getItem(KEY);
    const prev = raw ? (JSON.parse(raw) as BounceState) : null;
    const { state, tripped } = recordBounce(prev, now);
    sessionStorage.setItem(KEY, JSON.stringify(state));
    return !tripped;
  } catch {
    return true; // storage unavailable: allow the single redirect
  }
}

export function clearGuardBounces(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* best-effort */
  }
}
