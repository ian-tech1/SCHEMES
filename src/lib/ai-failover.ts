/**
 * Pure AI failover policy for Schemes document generation.
 * No keys are created here. This only orders legitimately configured
 * provider slots, cools down failing slots, and decides when the
 * existing local/template generator should take over.
 */

export type AiFailureKind =
  | "quota"
  | "auth"
  | "model"
  | "timeout"
  | "transient"
  | "quality"
  | "unknown";

export type ProviderSlot = {
  provider: string;
  /** Index within that provider's key ring; never the key itself. */
  keyIndex: number;
  source: "host-env" | "host-json" | "saved" | "personal";
};

export type SlotHealth = {
  failures: number;
  /** Epoch ms until which the slot is skipped. */
  cooldownUntil: number;
  lastKind?: AiFailureKind;
};

export const COOLDOWN_MS: Record<AiFailureKind, number> = {
  // Quota windows are usually minutes to a day; retrying every document
  // first (current behaviour) wastes the whole request budget.
  quota: 30 * 60_000,
  // A rejected key will not heal by itself; park it for a day, admin retests.
  auth: 24 * 60 * 60_000,
  model: 60 * 60_000,
  timeout: 5 * 60_000,
  transient: 60_000,
  // Quality failure is about the reply, not the slot: try next, short park.
  quality: 5 * 60_000,
  unknown: 5 * 60_000,
};

export function classifyAiFailure(message: string): AiFailureKind {
  const m = message.toLowerCase();
  if (/429|quota|rate.?limit|out of credits|insufficient|spending|billing|exhausted/.test(m)) return "quota";
  if (/\b401\b|\b403\b|invalid api key|unauthori[sz]ed|forbidden|rejected.*key/.test(m)) return "auth";
  if (/\b400\b|\b404\b|\b422\b|model.*(not found|rejected|does not exist)|unknown model/.test(m)) return "model";
  if (/timeout|timed out|aborted|exceeded the request time/.test(m)) return "timeout";
  if (/network|fetch failed|econnreset|econnrefused|eai_again|socket hang up|\b50[234]\b/.test(m)) return "transient";
  if (/quality checks|incomplete|empty document|readable document/.test(m)) return "quality";
  return "unknown";
}

/** Parse a Retry-After style hint (seconds) when a provider sends one. */
export function retryAfterMs(message: string): number | undefined {
  const match = message.match(/retry[- ]after[:\s]+(\d{1,6})/i);
  if (!match) return undefined;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  return Math.min(seconds * 1000, 24 * 60 * 60_000);
}

export function slotId(slot: ProviderSlot): string {
  return `${slot.provider}:${slot.source}:${slot.keyIndex}`;
}

export function recordFailure(
  health: Map<string, SlotHealth>,
  slot: ProviderSlot,
  message: string,
  now = Date.now(),
): AiFailureKind {
  const kind = classifyAiFailure(message);
  const id = slotId(slot);
  const previous = health.get(id);
  const failures = (previous?.failures ?? 0) + 1;
  // Exponential backoff on repeats, capped at 4x the base cooldown.
  const backoff = Math.min(2 ** (failures - 1), 4);
  const cooldown = retryAfterMs(message) ?? COOLDOWN_MS[kind] * backoff;
  health.set(id, { failures, cooldownUntil: now + cooldown, lastKind: kind });
  return kind;
}

export function recordSuccess(health: Map<string, SlotHealth>, slot: ProviderSlot): void {
  health.delete(slotId(slot));
}

/**
 * Order attempts: preferred provider first, then the rest, round-robin
 * rotated by `rotation` so the same first key is not drained every time.
 * Cooled-down slots are moved to the end (still usable as last resort
 * only when `includeCooled` is set), never silently dropped from admin view.
 */
export function orderSlots(
  slots: ProviderSlot[],
  health: Map<string, SlotHealth>,
  options: { preferred?: string; rotation?: number; now?: number; includeCooled?: boolean } = {},
): ProviderSlot[] {
  const now = options.now ?? Date.now();
  const preferred = options.preferred;
  const rank = (slot: ProviderSlot) => (preferred && slot.provider === preferred ? 0 : 1);
  const sorted = [...slots].sort((a, b) => rank(a) - rank(b));
  const rotation = sorted.length ? Math.abs(options.rotation ?? 0) % sorted.length : 0;
  // Rotate only the non-preferred tail so preference stays meaningful.
  const head = sorted.filter((s) => rank(s) === 0);
  const tail = sorted.filter((s) => rank(s) !== 0);
  const rotatedTail = tail.length ? [...tail.slice(rotation % tail.length), ...tail.slice(0, rotation % tail.length)] : tail;
  const ordered = [...head, ...rotatedTail];
  const ready = ordered.filter((s) => (health.get(slotId(s))?.cooldownUntil ?? 0) <= now);
  const cooled = ordered.filter((s) => (health.get(slotId(s))?.cooldownUntil ?? 0) > now);
  return options.includeCooled ? [...ready, ...cooled] : ready;
}

export type GenerationBudget = {
  /** Hard cap on provider attempts per document. */
  maxAttempts: number;
  /** Hard wall-clock budget across attempts, ms. */
  maxTotalMs: number;
  /** Per-attempt timeout ceiling, ms. */
  perAttemptMs: number;
};

export const DEFAULT_BUDGET: GenerationBudget = {
  // Every configured provider can be tried; the wall-clock budget remains the hard cap.
  maxAttempts: 48,
  maxTotalMs: 90_000,
  perAttemptMs: 45_000,
};

export function attemptTimeout(budget: GenerationBudget, elapsedMs: number): number {
  return Math.max(0, Math.min(budget.perAttemptMs, budget.maxTotalMs - elapsedMs));
}

export function shouldUseLocalFallback(
  attemptsTried: number,
  elapsedMs: number,
  budget: GenerationBudget = DEFAULT_BUDGET,
): boolean {
  return attemptsTried >= budget.maxAttempts || elapsedMs >= budget.maxTotalMs;
}

/** Admin-safe summary: counts and cooldowns only, never key material. */
export function failoverSummary(
  slots: ProviderSlot[],
  health: Map<string, SlotHealth>,
  now = Date.now(),
): { configuredSlots: number; readySlots: number; cooledSlots: number; providers: string[] } {
  const ready = slots.filter((s) => (health.get(slotId(s))?.cooldownUntil ?? 0) <= now).length;
  return {
    configuredSlots: slots.length,
    readySlots: ready,
    cooledSlots: slots.length - ready,
    providers: [...new Set(slots.map((s) => s.provider))].sort(),
  };
}
