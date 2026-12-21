import type { ModelCapabilities, ModelMeta, ProviderConfig, ProviderTask } from "./types";

/**
 * Pure routing logic: capability inference, candidate ordering (priority /
 * cost-aware / latency-aware), circuit-breaker transitions and retry backoff.
 * Kept free of DB and network access so it is directly unit-testable.
 */

export type RoutingStrategy = "priority" | "cost" | "latency" | "balanced";

export type Candidate = {
  provider: ProviderConfig;
  model: string;
  meta: ModelMeta;
  score: number;
  reasons: string[];
};

const EMBEDDING_HINT = /(embed|text-embedding|voyage|bge-|e5-|gte-)/i;
const IMAGE_HINT = /(dall-e|gpt-image|imagen|flux|stable-diffusion|sdxl|midjourney|image-generation|-image\b|image-)/i;
const VISION_HINT = /(gpt-4o|gpt-4\.1|gpt-5|claude|gemini|vision|-vl\b|qwen.*vl|llava|pixtral|llama-4|grok)/i;

export function inferCapabilities(model: string, providerType: string): ModelCapabilities {
  const embedding = EMBEDDING_HINT.test(model);
  const image = !embedding && IMAGE_HINT.test(model);
  const chat = !embedding && !image;
  return {
    chat,
    embedding,
    image,
    vision: chat && (VISION_HINT.test(model) || providerType === "anthropic" || providerType === "gemini"),
    tools: chat && providerType !== "openai-compatible" ? true : chat,
    json: chat,
    streaming: chat,
  };
}

export function inferTasks(model: string, providerType: string): ProviderTask[] {
  const caps = inferCapabilities(model, providerType);
  const tasks: ProviderTask[] = [];
  if (caps.chat) tasks.push("chat", "document");
  if (caps.embedding) tasks.push("embedding");
  if (caps.image) tasks.push("image");
  return tasks;
}

export function inferredMeta(model: string, provider: Pick<ProviderConfig, "type" | "defaultModel">): ModelMeta {
  return {
    model,
    tasks: inferTasks(model, provider.type),
    capabilities: inferCapabilities(model, provider.type),
    pricing: {},
    priority: 100,
    isDefault: model === provider.defaultModel,
    enabled: true,
    source: "inferred",
  };
}

export function metaFor(provider: ProviderConfig, model: string): ModelMeta {
  return provider.modelMeta.find((meta) => meta.model === model) || inferredMeta(model, provider);
}

function taskMatches(meta: ModelMeta, task: ProviderTask): boolean {
  if (meta.tasks.includes(task)) return true;
  // Document generation is chat with structured output.
  if (task === "document") return meta.capabilities.chat;
  if (task === "chat") return meta.capabilities.chat;
  if (task === "embedding") return meta.capabilities.embedding;
  if (task === "image") return meta.capabilities.image;
  return false;
}

/** Estimated USD cost of a request on this model; Infinity when pricing is unknown. */
export function estimateModelCost(meta: ModelMeta, input: { promptTokens?: number; completionTokens?: number; images?: number; task: ProviderTask }): number {
  const { pricing } = meta;
  if (input.task === "image") {
    return pricing.imagePerUnit === undefined ? Number.POSITIVE_INFINITY : pricing.imagePerUnit * Math.max(1, input.images || 1);
  }
  if (input.task === "embedding") {
    const rate = pricing.embeddingPerMillion ?? pricing.inputPerMillion;
    return rate === undefined ? Number.POSITIVE_INFINITY : ((input.promptTokens || 0) * rate) / 1_000_000;
  }
  if (pricing.inputPerMillion === undefined && pricing.outputPerMillion === undefined) return Number.POSITIVE_INFINITY;
  return (((input.promptTokens || 0) * (pricing.inputPerMillion || 0)) + ((input.completionTokens || 0) * (pricing.outputPerMillion || 0))) / 1_000_000;
}

export function costFromUsage(meta: ModelMeta, promptTokens: number, completionTokens: number): number | undefined {
  const cost = estimateModelCost(meta, { promptTokens, completionTokens, task: "chat" });
  return Number.isFinite(cost) ? Number(cost.toFixed(8)) : undefined;
}

function errorRate(provider: ProviderConfig): number {
  return provider.health.totalRequests > 0 ? provider.health.totalErrors / provider.health.totalRequests : 0;
}

function avgLatencyMs(provider: ProviderConfig): number | null {
  return provider.health.totalRequests > 0 ? provider.health.totalLatencyMs / provider.health.totalRequests : provider.health.lastLatencyMs;
}

export type SelectOptions = {
  task: ProviderTask;
  model?: string;
  providerId?: number;
  strategy?: RoutingStrategy;
  /** Rough token counts used only for cost-aware ordering. */
  estimatedPromptTokens?: number;
  estimatedCompletionTokens?: number;
  now?: number;
};

/**
 * Ordered fallback candidates for a request. Explicit model/provider choices
 * are honoured strictly; otherwise every enabled provider/model able to serve
 * the task is ranked. Providers in cooldown are skipped unless that would
 * leave no candidate at all (then the earliest-expiring one goes first).
 */
export function selectCandidates(providers: ProviderConfig[], options: SelectOptions): Candidate[] {
  const now = options.now ?? Date.now();
  const strategy = options.strategy ?? "priority";
  const pool = providers.filter((provider) => provider.enabled && provider.apiKey && (!options.providerId || provider.id === options.providerId));
  const candidates: Candidate[] = [];

  for (const provider of pool) {
    const models = options.model ? [options.model] : provider.models;
    for (const model of models) {
      if (!provider.models.includes(model)) continue;
      const meta = metaFor(provider, model);
      if (!meta.enabled) continue;
      if (!options.model && !taskMatches(meta, options.task)) continue;
      if (options.model && !taskMatches(meta, options.task) && options.task !== "chat") continue;
      const reasons: string[] = [];
      const rate = errorRate(provider);
      const latency = avgLatencyMs(provider);
      const cost = estimateModelCost(meta, {
        promptTokens: options.estimatedPromptTokens ?? 1000,
        completionTokens: options.estimatedCompletionTokens ?? 500,
        task: options.task,
      });
      // Each strategy leads with its own signal; failover/model priority is
      // the primary sort for "priority" and a tiebreaker elsewhere.
      let score: number;
      if (strategy === "cost") {
        score = (Number.isFinite(cost) ? cost * 10_000 : 1_000_000) + provider.failoverPriority + meta.priority / 100;
        reasons.push(Number.isFinite(cost) ? `est. $${cost.toFixed(6)}` : "pricing unknown");
      } else if (strategy === "latency") {
        score = (latency === null ? 5_000 : latency) + provider.failoverPriority + meta.priority / 100;
        reasons.push(latency === null ? "latency unknown" : `avg ${Math.round(latency)}ms`);
      } else if (strategy === "balanced") {
        score = provider.failoverPriority * 10 + meta.priority
          + (Number.isFinite(cost) ? cost * 10_000 : 5_000)
          + (latency === null ? 250 : Math.min(latency / 10, 2_000));
        reasons.push(Number.isFinite(cost) ? `est. $${cost.toFixed(6)}` : "pricing unknown");
        reasons.push(latency === null ? "latency unknown" : `avg ${Math.round(latency)}ms`);
      } else {
        score = provider.failoverPriority * 1000 + meta.priority;
      }
      if (meta.isDefault || model === provider.defaultModel) { score -= strategy === "priority" ? 50 : 1; reasons.push("default model"); }
      if (rate > 0) { score += rate * 4_000; reasons.push(`${Math.round(rate * 100)}% errors`); }
      if (provider.health.consecutiveFailures > 0) score += provider.health.consecutiveFailures * 200;
      candidates.push({ provider, model, meta, score, reasons });
    }
  }

  candidates.sort((a, b) => a.score - b.score || a.provider.id - b.provider.id || a.model.localeCompare(b.model));
  const cooled = (candidate: Candidate) => {
    const until = candidate.provider.health.cooldownUntil;
    return until !== null && new Date(until).getTime() > now;
  };
  const available = candidates.filter((candidate) => !cooled(candidate));
  if (available.length) return available;
  return candidates.sort((a, b) => new Date(a.provider.health.cooldownUntil || 0).getTime() - new Date(b.provider.health.cooldownUntil || 0).getTime());
}

/* ------------------------------------------------------------------ */
/* Circuit breaker / cooldown                                          */
/* ------------------------------------------------------------------ */

export const CIRCUIT_FAILURE_THRESHOLD = 5;
export const CIRCUIT_BASE_COOLDOWN_MS = 30_000;
export const CIRCUIT_MAX_COOLDOWN_MS = 15 * 60_000;

export type CircuitState = { consecutiveFailures: number; cooldownUntil: string | null };

export function circuitOnFailure(state: CircuitState, now = Date.now(), status?: number): CircuitState & { tripped: boolean } {
  const consecutiveFailures = state.consecutiveFailures + 1;
  // Auth failures will not fix themselves quickly: cool down immediately.
  const authFailure = status === 401 || status === 403;
  const tripped = authFailure || consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD;
  if (!tripped) return { consecutiveFailures, cooldownUntil: state.cooldownUntil, tripped: false };
  const exponent = Math.max(0, consecutiveFailures - CIRCUIT_FAILURE_THRESHOLD);
  const cooldownMs = Math.min(CIRCUIT_BASE_COOLDOWN_MS * 2 ** exponent, CIRCUIT_MAX_COOLDOWN_MS);
  return { consecutiveFailures, cooldownUntil: new Date(now + cooldownMs).toISOString(), tripped: true };
}

export function circuitOnSuccess(): CircuitState {
  return { consecutiveFailures: 0, cooldownUntil: null };
}

export function isRetryableStatus(status: number | undefined): boolean {
  return !status || status === 408 || status === 409 || status === 429 || status >= 500;
}

/** Exponential backoff with full jitter; honours Retry-After when present. */
export function backoffDelayMs(attempt: number, retryAfterMs?: number, random: () => number = Math.random): number {
  if (retryAfterMs !== undefined) return Math.min(retryAfterMs, 30_000);
  const ceiling = Math.min(500 * 2 ** attempt, 8_000);
  return Math.round(ceiling * (0.5 + random() * 0.5));
}
