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
  attemptTimeout, classifyAiFailure, COOLDOWN_MS, DEFAULT_BUDGET, failoverSummary, orderSlots, recordFailure,
  recordSuccess, shouldUseLocalFallback,
  type GenerationBudget, type ProviderSlot, type SlotHealth,
} from "./ai-failover.ts";
import { hostEnvKeyRing, mergeKeyRings, providerEnvStatus } from "./ai-provider-env.ts";
import { createHash } from "node:crypto";

// These hashes let health checks and generation share per-key cooldowns
// without retaining or exposing credential values.
const health = new Map<string, SlotHealth>();
const keyCooldowns = new Map<string, number>();

function keyHealthId(provider: string, key: string): string {
  return `${provider}:${createHash("sha256").update(key).digest("hex")}`;
}

export function recordProviderProbe(provider: string, key: string, error?: string, now = Date.now()): void {
  const id = keyHealthId(provider, key);
  if (!error) {
    keyCooldowns.delete(id);
    return;
  }
  keyCooldowns.set(id, now + COOLDOWN_MS[classifyAiFailure(error)]);
}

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
  const entries = slotsFromRing(options.ring)
    .filter(({ slot, key }) => (keyCooldowns.get(keyHealthId(slot.provider, key)) ?? 0) <= started);
  const byId = new Map(entries.map((e) => [`${e.slot.provider}:${e.slot.source}:${e.slot.keyIndex}`, e]));
  const ordered = orderSlots(entries.map((e) => e.slot), health, {
    preferred: options.preferred,
    rotation: 0,
    now: started,
  });
  const failureKinds: string[] = [];
  let attempts = 0;
  for (const slot of ordered) {
    const elapsed = now() - started;
    if (shouldUseLocalFallback(attempts, elapsed, budget)) break;
    const entry = byId.get(`${slot.provider}:${slot.source}:${slot.keyIndex}`);
    if (!entry) continue;
    let lastError: unknown;
    for (let retry = 0; retry < 2; retry++) {
      if (shouldUseLocalFallback(attempts, now() - started, budget)) break;
      attempts++;
      try {
        const text = await options.attempt(slot, entry.key, attemptTimeout(budget, now() - started));
        if (!text?.trim()) throw new Error("empty document");
        recordSuccess(health, slot);
        recordProviderProbe(slot.provider, entry.key);
        return { text, source: "ai", provider: slot.provider, attempts, failureKinds };
      } catch (err) {
        lastError = err;
        const message = err instanceof Error ? err.message : String(err);
        recordProviderProbe(slot.provider, entry.key, message, now());
        if (retry > 0 || !/network|fetch failed|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up/i.test(message)) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    if (lastError !== undefined) failureKinds.push(recordFailure(health, slot, lastError instanceof Error ? lastError.message : String(lastError), now()));
  }
  // Never-empty path: local/template generator, labelled by caller for
  // teacher review. Also reached when no provider is configured at all.
  return { text: options.localFallback(), source: "local", attempts, failureKinds };
}

/** Admin/health-safe summary: names, counts, cooldowns — never values. */
export function writerRouterStatus(env: Record<string, string | undefined> = process.env) {
  const ring = mergeKeyRings(hostEnvKeyRing(env));
  if (env.OLLAMA_BASE_URL?.trim() && !ring.ollama?.length) ring.ollama = ["ollama-local"];
  const slots = slotsFromRing(ring).map((e) => e.slot);
  return {
    configuredProviders: Object.keys(ring).length,
    ...failoverSummary(slots, health),
    localFallback: true,
  };
}
