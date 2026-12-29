/**
 * Writer router adapter (server-only): the one place ai.server.ts calls
 * to run a document generation across every legitimately configured
 * provider slot with rotation, cooldown and a hard budget, then fall
 * back to the local/template generator. No accounts or keys are created;
 * rotation is only among keys the owner legitimately holds.
 *
 * Wiring in ai.server.ts (not in the migration-fix snapshot):
 *   const ring = mergeKeyRings(hostEnvKeyRing(process.env), hostProviderKeyRing(), savedRing);
 *   const result = await runWriterWithFailover({
 *     ring, preferred: credentials.preferred,
 *     attempt: (slot, key, timeoutMs) => callProvider(slot.provider, key, brief, timeoutMs),
 *     localFallback: () => createLocalDraft(brief),
 *   });
 *   return result.text; // result.source: "ai" | "local", result.provider?
 */
import {
  attemptTimeout, DEFAULT_BUDGET, failoverSummary, orderSlots, recordFailure,
  recordSuccess, shouldUseLocalFallback,
  type GenerationBudget, type ProviderSlot, type SlotHealth,
} from "./ai-failover.ts";
import { hostEnvKeyRing, mergeKeyRings, providerEnvStatus } from "./ai-provider-env.ts";

// Per-instance health: a cooled slot is skipped on this instance until its
// cooldown ends. DB persistence is optional later; correctness (budget +
// local fallback) does not depend on it.
const health = new Map<string, SlotHealth>();
let rotationCounter = 0;

export type WriterAttempt = (slot: ProviderSlot, key: string, timeoutMs: number) => Promise<string>;

export type WriterResult = {
  text: string;
  source: "ai" | "local";
  provider?: string;
  attempts: number;
  /** Failure kinds only — never key material or provider error bodies. */
  failureKinds: string[];
};

export function slotsFromRing(
  ring: Record<string, string[]>,
  source: ProviderSlot["source"] = "host-env",
): Array<{ slot: ProviderSlot; key: string }> {
  return Object.entries(ring).flatMap(([provider, keys]) =>
    keys.map((key, keyIndex) => ({ slot: { provider, keyIndex, source }, key })));
}

export async function runWriterWithFailover(options: {
  ring: Record<string, string[]>;
  preferred?: string;
  attempt: WriterAttempt;
  localFallback: () => string;
  budget?: GenerationBudget;
  now?: () => number;
}): Promise<WriterResult> {
  const budget = options.budget ?? DEFAULT_BUDGET;
  const now = options.now ?? Date.now;
  const started = now();
  const entries = slotsFromRing(options.ring);
  const byId = new Map(entries.map((e) => [`${e.slot.provider}:${e.slot.source}:${e.slot.keyIndex}`, e]));
  const ordered = orderSlots(entries.map((e) => e.slot), health, {
    preferred: options.preferred,
    rotation: rotationCounter++,
    now: started,
  });
  const failureKinds: string[] = [];
  let attempts = 0;
  for (const slot of ordered) {
    const elapsed = now() - started;
    if (shouldUseLocalFallback(attempts, elapsed, budget)) break;
    const entry = byId.get(`${slot.provider}:${slot.source}:${slot.keyIndex}`);
    if (!entry) continue;
    attempts++;
    try {
      const text = await options.attempt(slot, entry.key, attemptTimeout(budget, elapsed));
      if (!text?.trim()) throw new Error("empty document");
      recordSuccess(health, slot);
      return { text, source: "ai", provider: slot.provider, attempts, failureKinds };
    } catch (err) {
      failureKinds.push(recordFailure(health, slot, err instanceof Error ? err.message : String(err), now()));
    }
  }
  // Never-empty path: local/template generator, labelled by caller for
  // teacher review. Also reached when no provider is configured at all.
  return { text: options.localFallback(), source: "local", attempts, failureKinds };
}

/** Admin/health-safe summary: names, counts, cooldowns — never values. */
export function writerRouterStatus(env: Record<string, string | undefined> = process.env) {
  const ring = mergeKeyRings(hostEnvKeyRing(env));
  const slots = slotsFromRing(ring).map((e) => e.slot);
  return {
    configuredProviders: Object.keys(ring).length,
    ...failoverSummary(slots, health),
    localFallback: true,
  };
}
