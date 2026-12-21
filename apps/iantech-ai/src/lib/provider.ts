import { randomUUID } from "node:crypto";
import { withDateContext } from "@/lib/date-context";
import { execute, rows } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { adapterFor } from "@/lib/providers";
import {
  backoffDelayMs, circuitOnFailure, circuitOnSuccess, costFromUsage, estimateModelCost,
  inferredMeta, isRetryableStatus, selectCandidates,
  type Candidate, type RoutingStrategy,
} from "@/lib/providers/routing";
import {
  ProviderError,
  type ChatMessage, type ChatRequest, type DiscoveredModel, type ModelMeta,
  type NormalizedChat, type ProviderConfig, type ProviderHealthState, type ProviderTask, type StreamChunk,
} from "@/lib/providers/types";

export type { ChatMessage } from "@/lib/providers/types";
export type { RoutingStrategy } from "@/lib/providers/routing";

export type ProviderResult = {
  id: string;
  provider: string;
  providerId: number;
  model: string;
  content: string;
  promptTokens: number;
  completionTokens: number;
  finishReason: string;
  choices: NormalizedChat["choices"];
  usage: NormalizedChat["usage"];
  /** USD cost from per-model pricing when configured. */
  costUsd?: number;
  latencyMs: number;
  attempts: number;
  warnings: string[];
  raw: unknown;
};

export type ChatInput = Omit<ChatRequest, "model" | "messages"> & {
  messages: ChatMessage[];
  model?: string;
  providerId?: number;
  /** Legacy flag from document generation; maps to response_format json_object. */
  jsonMode?: boolean;
  stream?: boolean;
  task?: ProviderTask;
  routing?: RoutingStrategy;
  /** Test/integration hooks; production callers omit these. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxRetriesPerProvider?: number;
};

type NonStreamOutput = { result: ProviderResult; providerId: number };
type StreamOutput = {
  response: Response;
  provider: string;
  providerId: number;
  model: string;
  requestId: string;
  warnings: string[];
  attempts: number;
};

type ProviderRow = {
  id: number; provider: string; label: string; base_url: string; encrypted_api_key: string;
  models: string | string[]; default_model: string; failover_priority: number; enabled?: number;
  config?: unknown; health_status?: string; last_checked_at?: string | Date | null; last_error?: string;
  last_latency_ms?: number | null; consecutive_failures?: number; cooldown_until?: string | Date | null;
  total_requests?: number; total_errors?: number; total_latency_ms?: number;
};

type ModelRow = {
  provider_id: number; model_id: string; display_name: string; tasks: unknown; capabilities: unknown;
  input_price_per_million: string | number | null; output_price_per_million: string | number | null;
  embedding_price_per_million: string | number | null; image_price_per_unit: string | number | null;
  context_window: number | null; max_output_tokens: number | null; priority: number;
  is_default: number; enabled: number; source: string;
};

function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "object") return value as T;
  try { return JSON.parse(String(value)) as T; } catch { return fallback; }
}

function parseModels(value: string | string[]): string[] {
  const parsed = parseJson<unknown>(value, []);
  return Array.isArray(parsed) ? parsed.filter((model): model is string => typeof model === "string") : [];
}

function toIso(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function healthFromRow(row: ProviderRow): ProviderHealthState {
  const cooldownUntil = toIso(row.cooldown_until);
  const status = cooldownUntil && new Date(cooldownUntil).getTime() > Date.now()
    ? "cooldown"
    : (["healthy", "degraded", "error", "unknown"].includes(row.health_status || "") ? row.health_status as ProviderHealthState["status"] : "unknown");
  return {
    status,
    consecutiveFailures: Number(row.consecutive_failures || 0),
    cooldownUntil,
    lastCheckedAt: toIso(row.last_checked_at),
    lastError: row.last_error || "",
    lastLatencyMs: row.last_latency_ms === null || row.last_latency_ms === undefined ? null : Number(row.last_latency_ms),
    totalRequests: Number(row.total_requests || 0),
    totalErrors: Number(row.total_errors || 0),
    totalLatencyMs: Number(row.total_latency_ms || 0),
  };
}

function metaFromRow(row: ModelRow, provider: { type: ProviderConfig["type"]; defaultModel: string }): ModelMeta {
  const inferred = inferredMeta(row.model_id, provider);
  const tasks = parseJson<string[]>(row.tasks, []);
  const capabilities = parseJson<Record<string, boolean>>(row.capabilities, {});
  const price = (value: string | number | null) => (value === null || value === undefined ? undefined : Number(value));
  return {
    model: row.model_id,
    displayName: row.display_name || undefined,
    tasks: (tasks.length ? tasks : inferred.tasks) as ModelMeta["tasks"],
    capabilities: { ...inferred.capabilities, ...capabilities },
    pricing: {
      inputPerMillion: price(row.input_price_per_million),
      outputPerMillion: price(row.output_price_per_million),
      embeddingPerMillion: price(row.embedding_price_per_million),
      imagePerUnit: price(row.image_price_per_unit),
    },
    priority: Number(row.priority ?? 100),
    isDefault: Boolean(row.is_default) || row.model_id === provider.defaultModel,
    enabled: Boolean(row.enabled),
    contextWindow: row.context_window ?? undefined,
    maxOutputTokens: row.max_output_tokens ?? undefined,
    source: row.source === "discovered" ? "discovered" : "manual",
  };
}

/**
 * Load configured providers with decrypted credentials (server-side only).
 * Tolerates migration 0004 not having run yet by falling back to the legacy
 * columns, so code can deploy ahead of schema without breaking chat.
 */
export async function loadProviders(options: { enabledOnly?: boolean } = {}): Promise<ProviderConfig[]> {
  const enabledOnly = options.enabledOnly ?? true;
  let providerRows: ProviderRow[];
  try {
    providerRows = await rows<ProviderRow>(
      `SELECT id,provider,label,base_url,encrypted_api_key,models,default_model,failover_priority,enabled,
              config,health_status,last_checked_at,last_error,last_latency_ms,consecutive_failures,
              cooldown_until,total_requests,total_errors,total_latency_ms
         FROM provider_settings ${enabledOnly ? "WHERE enabled=1" : ""} ORDER BY failover_priority,id`,
    );
  } catch {
    providerRows = await rows<ProviderRow>(
      `SELECT id,provider,label,base_url,encrypted_api_key,models,default_model,failover_priority,enabled
         FROM provider_settings ${enabledOnly ? "WHERE enabled=1" : ""} ORDER BY failover_priority,id`,
    );
  }
  let modelRows: ModelRow[] = [];
  try {
    modelRows = await rows<ModelRow>(
      `SELECT provider_id,model_id,display_name,tasks,capabilities,input_price_per_million,output_price_per_million,
              embedding_price_per_million,image_price_per_unit,context_window,max_output_tokens,priority,is_default,enabled,source
         FROM provider_models ORDER BY provider_id,priority,model_id`,
    );
  } catch { /* Migration 0004 pending: inferred metadata is used. */ }

  return providerRows.map((row) => {
    const type = (["anthropic", "gemini"].includes(row.provider) ? row.provider : "openai-compatible") as ProviderConfig["type"];
    const models = parseModels(row.models);
    const meta = modelRows.filter((model) => Number(model.provider_id) === Number(row.id))
      .map((model) => metaFromRow(model, { type, defaultModel: row.default_model }));
    // Enabled provider_models rows extend the allowlist (e.g. after discovery sync).
    for (const entry of meta) if (entry.enabled && !models.includes(entry.model)) models.push(entry.model);
    let apiKey = "";
    let credentialError = "";
    try {
      apiKey = decryptSecret(row.encrypted_api_key);
    } catch {
      // e.g. AI_APP_SECRET rotated: keep the provider visible in admin with
      // an honest error instead of failing every list/chat request.
      credentialError = "Stored credential could not be decrypted. Re-save this provider with its API key.";
    }
    const health = healthFromRow(row);
    if (credentialError) { health.status = "error"; health.lastError = credentialError; }
    return {
      id: Number(row.id),
      type,
      provider: type,
      label: row.label,
      baseUrl: row.base_url,
      apiKey,
      models,
      defaultModel: row.default_model,
      failoverPriority: Number(row.failover_priority),
      enabled: row.enabled === undefined ? true : Boolean(row.enabled),
      config: parseJson(row.config, {}),
      modelMeta: meta,
      health,
    } satisfies ProviderConfig;
  });
}

async function getProviders(providerId?: number): Promise<ProviderConfig[]> {
  const configured = await loadProviders();
  if (providerId && !configured.some((provider) => provider.id === providerId)) {
    throw Object.assign(new Error("The requested provider is not configured or enabled."), { status: 400, code: "invalid_request" });
  }
  return providerId ? configured.filter((provider) => provider.id === providerId) : configured;
}

/* ------------------------------------------------------------------ */
/* Health / stats recording (best-effort; never fails the request)     */
/* ------------------------------------------------------------------ */

type Outcome = {
  candidate: Candidate;
  task: ProviderTask;
  requestId: string;
  success: boolean;
  statusCode?: number;
  latencyMs: number;
  promptTokens?: number;
  completionTokens?: number;
  costUsd?: number;
  errorCode?: string;
  errorMessage?: string;
  /** Injected-provider runs (tests) skip DB writes. */
  record?: boolean;
};

async function recordOutcome(outcome: Outcome): Promise<void> {
  if (outcome.record === false) return;
  const { provider } = outcome.candidate;
  try {
    await execute(
      `INSERT INTO provider_request_stats (request_id,provider_id,provider,model,task,success,status_code,latency_ms,prompt_tokens,completion_tokens,estimated_cost_usd,error_code)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [outcome.requestId, provider.id, provider.type, outcome.candidate.model, outcome.task, outcome.success ? 1 : 0,
       outcome.statusCode ?? null, Math.round(outcome.latencyMs), outcome.promptTokens || 0, outcome.completionTokens || 0,
       outcome.costUsd || 0, (outcome.errorCode || "").slice(0, 64)],
    );
  } catch { /* Stats table may not exist yet (migration 0004 pending). */ }
  try {
    if (outcome.success) {
      const circuit = circuitOnSuccess();
      await execute(
        `UPDATE provider_settings SET health_status='healthy',last_checked_at=CURRENT_TIMESTAMP,last_error='',
           last_latency_ms=?,consecutive_failures=?,cooldown_until=NULL,
           total_requests=total_requests+1,total_latency_ms=total_latency_ms+? WHERE id=?`,
        [Math.round(outcome.latencyMs), circuit.consecutiveFailures, Math.round(outcome.latencyMs), provider.id],
      );
    } else {
      const circuit = circuitOnFailure(
        { consecutiveFailures: provider.health.consecutiveFailures, cooldownUntil: provider.health.cooldownUntil },
        Date.now(),
        outcome.statusCode,
      );
      await execute(
        `UPDATE provider_settings SET health_status=?,last_checked_at=CURRENT_TIMESTAMP,last_error=?,
           last_latency_ms=?,consecutive_failures=?,cooldown_until=?,
           total_requests=total_requests+1,total_errors=total_errors+1,total_latency_ms=total_latency_ms+? WHERE id=?`,
        [circuit.tripped ? "cooldown" : "degraded", (outcome.errorMessage || "").slice(0, 500),
         Math.round(outcome.latencyMs), circuit.consecutiveFailures, circuit.cooldownUntil,
         Math.round(outcome.latencyMs), provider.id],
      );
    }
  } catch { /* Health columns may not exist yet (migration 0004 pending). */ }
}

/* ------------------------------------------------------------------ */
/* Candidate attempt loop: retry with backoff, then fallback           */
/* ------------------------------------------------------------------ */

type AttemptOptions = {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxRetriesPerProvider?: number;
  record?: boolean;
  /** Streaming: success is recorded when the stream finishes, with usage. */
  deferSuccessRecord?: boolean;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function asProviderError(error: unknown, candidate: Candidate, requestId: string): ProviderError {
  if (error instanceof ProviderError) return error;
  const status = Number((error as { status?: number })?.status) || 502;
  return new ProviderError(error instanceof Error ? error.message : "Provider request failed.", {
    status,
    code: (error as { code?: string })?.code || "provider_error",
    provider: candidate.provider.type,
    model: candidate.model,
    requestId,
    retryAfterMs: (error as { retryAfterMs?: number })?.retryAfterMs,
  });
}

/** Whether to fall through to the next candidate after this failure. */
function shouldFallback(error: ProviderError): boolean {
  if (isRetryableStatus(error.status)) return true;
  // Bad credential / missing model / unsupported feature on one upstream
  // may succeed on another (e.g. embeddings on Anthropic vs Gemini).
  return error.status === 401 || error.status === 403 || error.status === 404 || error.code === "unsupported_capability";
}

async function attemptCandidates<T>(
  candidates: Candidate[],
  task: ProviderTask,
  requestId: string,
  options: AttemptOptions,
  run: (candidate: Candidate) => Promise<{ value: T; promptTokens?: number; completionTokens?: number; costUsd?: number }>,
): Promise<{ value: T; candidate: Candidate; attempts: number; latencyMs: number }> {
  const sleep = options.sleep || defaultSleep;
  const maxRetries = options.maxRetriesPerProvider ?? 2;
  let attempts = 0;
  let lastError: ProviderError | undefined;
  for (const candidate of candidates) {
    for (let retry = 0; retry <= maxRetries; retry++) {
      attempts++;
      const started = Date.now();
      try {
        const outcome = await run(candidate);
        const latencyMs = Date.now() - started;
        if (!options.deferSuccessRecord) await recordOutcome({ candidate, task, requestId, success: true, latencyMs, promptTokens: outcome.promptTokens, completionTokens: outcome.completionTokens, costUsd: outcome.costUsd, record: options.record });
        return { value: outcome.value, candidate, attempts, latencyMs };
      } catch (error) {
        const providerError = asProviderError(error, candidate, requestId);
        lastError = providerError;
        const latencyMs = Date.now() - started;
        await recordOutcome({ candidate, task, requestId, success: false, statusCode: providerError.status, latencyMs, errorCode: providerError.code, errorMessage: providerError.message, record: options.record });
        const canRetrySame = retry < maxRetries && isRetryableStatus(providerError.status);
        if (canRetrySame) {
          await sleep(backoffDelayMs(retry, providerError.retryAfterMs));
          continue;
        }
        if (!shouldFallback(providerError)) throw providerError;
        break;
      }
    }
  }
  throw lastError || new ProviderError("No configured provider could serve this request.", { status: 502, code: "provider_error", requestId });
}

function noCandidateError(providers: ProviderConfig[], model: string | undefined, task: ProviderTask): ProviderError {
  if (!providers.length) return new ProviderError("No AI provider is configured. Add an upstream provider in Admin → Providers.", { status: 503, code: "provider_not_configured" });
  if (model) return new ProviderError(`The requested model "${model}" is not enabled on any configured provider for ${task} requests.`, { status: 400, code: "model_not_found" });
  return new ProviderError(`No configured provider supports ${task} requests. Configure a model for this task in Admin → Providers.`, { status: 400, code: "unsupported_capability" });
}

function chatRequestFor(input: ChatInput, candidate: Candidate): ChatRequest {
  return {
    model: candidate.model,
    messages: withDateContext(input.messages as {role:string;content:unknown}[]) as ChatMessage[],
    topP: input.topP,
    stop: input.stop,
    seed: input.seed,
    n: input.n,
    presencePenalty: input.presencePenalty,
    frequencyPenalty: input.frequencyPenalty,
    logitBias: input.logitBias,
    logprobs: input.logprobs,
    topLogprobs: input.topLogprobs,
    tools: input.tools,
    toolChoice: input.toolChoice,
    parallelToolCalls: input.parallelToolCalls,
    user: input.user,
    reasoningEffort: input.reasoningEffort,
    serviceTier: input.serviceTier,
    metadata: input.metadata,
    streamOptions: input.streamOptions,
    responseFormat: input.responseFormat ?? (input.jsonMode ? { type: "json_object" } : undefined),
    temperature: input.temperature ?? 0.4,
    maxTokens: input.maxTokens ?? 2200,
  };
}

export function completeChat(input: ChatInput & { stream: true }): Promise<StreamOutput>;
export function completeChat(input: ChatInput & { stream?: false }): Promise<NonStreamOutput>;
export function completeChat(input: ChatInput): Promise<NonStreamOutput | StreamOutput>;
export async function completeChat(input: ChatInput): Promise<NonStreamOutput | StreamOutput> {
  const providers = await getProviders(input.providerId);
  return completeChatWithProviders(providers, input);
}

/** Engine entry point with providers supplied directly (used by tests with mock upstreams). */
export async function completeChatWithProviders(
  providers: ProviderConfig[],
  input: ChatInput & { recordStats?: boolean },
): Promise<NonStreamOutput | StreamOutput> {
  // Document generation (generation.ts) signals itself with jsonMode.
  const task = input.task ?? (input.jsonMode ? "document" : "chat");
  const requestId = randomUUID();
  const estimatedPrompt = Math.ceil(JSON.stringify(input.messages).length / 4);
  const candidates = selectCandidates(providers, {
    task,
    model: input.model,
    providerId: input.providerId,
    strategy: input.routing,
    estimatedPromptTokens: estimatedPrompt,
    estimatedCompletionTokens: input.maxTokens ?? 500,
  });
  if (!candidates.length) throw noCandidateError(providers, input.model, task);
  const attemptOptions: AttemptOptions = { fetchImpl: input.fetchImpl, sleep: input.sleep, maxRetriesPerProvider: input.maxRetriesPerProvider, record: input.recordStats, deferSuccessRecord: Boolean(input.stream) };

  if (input.stream) {
    const started = Date.now();
    const { value, candidate, attempts } = await attemptCandidates(candidates, task, requestId, attemptOptions, async (candidate) => {
      const stream = await adapterFor(candidate.provider.type).chatStream(candidate.provider, chatRequestFor(input, candidate), { requestId, fetchImpl: input.fetchImpl });
      // Pull the first chunk here so an upstream that fails immediately can
      // still fall back to the next candidate before bytes reach the client.
      const iterator = stream[Symbol.asyncIterator]();
      const first = await iterator.next();
      return { value: { iterator, first } };
    });
    const response = sseResponse(value.iterator, value.first, {
      requestId,
      model: candidate.model,
      onFinish: async (usage, error) => {
        await recordOutcome({
          candidate, task, requestId, success: !error, latencyMs: Date.now() - started,
          promptTokens: usage?.promptTokens, completionTokens: usage?.completionTokens,
          costUsd: usage ? costFromUsage(candidate.meta, usage.promptTokens, usage.completionTokens) : undefined,
          errorCode: error ? "stream_error" : "", errorMessage: error?.message, record: input.recordStats,
        });
      },
    });
    return { response, provider: candidate.provider.type, providerId: candidate.provider.id, model: candidate.model, requestId, warnings: [], attempts };
  }

  const { value, candidate, attempts, latencyMs } = await attemptCandidates(candidates, task, requestId, attemptOptions, async (candidate) => {
    const normalized = await adapterFor(candidate.provider.type).chat(candidate.provider, chatRequestFor(input, candidate), { requestId, fetchImpl: input.fetchImpl });
    return {
      value: normalized,
      promptTokens: normalized.usage.promptTokens,
      completionTokens: normalized.usage.completionTokens,
      costUsd: costFromUsage(candidate.meta, normalized.usage.promptTokens, normalized.usage.completionTokens),
    };
  });
  const first = value.choices[0];
  return {
    providerId: candidate.provider.id,
    result: {
      id: value.id,
      provider: candidate.provider.type,
      providerId: candidate.provider.id,
      model: value.model || candidate.model,
      content: first?.message.content ?? "",
      promptTokens: value.usage.promptTokens,
      completionTokens: value.usage.completionTokens,
      finishReason: first?.finishReason || "stop",
      choices: value.choices,
      usage: value.usage,
      costUsd: costFromUsage(candidate.meta, value.usage.promptTokens, value.usage.completionTokens),
      latencyMs,
      attempts,
      warnings: value.warnings,
      raw: value.raw,
    },
  };
}

/** Encode normalized chunks as OpenAI-shaped SSE, tracking usage for stats. */
function sseResponse(
  iterator: AsyncIterator<StreamChunk>,
  first: IteratorResult<StreamChunk>,
  options: { requestId: string; model: string; onFinish: (usage: StreamChunk["usage"], error?: Error) => Promise<void> },
): Response {
  const encoder = new TextEncoder();
  let usage: StreamChunk["usage"];
  let finished = false;
  const finish = async (error?: Error) => {
    if (finished) return;
    finished = true;
    await options.onFinish(usage, error).catch(() => undefined);
  };
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (chunk: StreamChunk) => {
        if (chunk.usage) usage = chunk.usage;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({
          id: chunk.id,
          object: "chat.completion.chunk",
          created: Math.floor(Date.now() / 1000),
          model: chunk.model || options.model,
          choices: chunk.choices.map((choice) => ({
            index: choice.index,
            delta: choice.delta,
            finish_reason: choice.finishReason,
            ...(choice.logprobs !== undefined ? { logprobs: choice.logprobs } : {}),
          })),
          ...(chunk.usage ? { usage: { prompt_tokens: chunk.usage.promptTokens, completion_tokens: chunk.usage.completionTokens, total_tokens: chunk.usage.totalTokens } } : {}),
        })}\n\n`));
      };
      try {
        let current = first;
        while (!current.done) {
          emit(current.value);
          current = await iterator.next();
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        await finish();
        controller.close();
      } catch (error) {
        const providerError = error instanceof Error ? error : new Error("Upstream stream interrupted.");
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: { message: providerError.message.slice(0, 500), type: "server_error", code: "stream_error" } })}\n\n`));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        await finish(providerError);
        controller.close();
      }
    },
    async cancel() {
      await iterator.return?.().catch(() => undefined);
      await finish(new Error("Client disconnected."));
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform" } });
}

/* ------------------------------------------------------------------ */
/* Embeddings / images                                                 */
/* ------------------------------------------------------------------ */

export type ProviderJsonInput = {
  endpoint: "embeddings" | "images/generations";
  body: Record<string, unknown>;
  model?: string;
  providerId?: number;
  routing?: RoutingStrategy;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

export async function callProviderJson(input: ProviderJsonInput) {
  const providers = await getProviders(input.providerId);
  return callProviderJsonWithProviders(providers, input);
}

export async function callProviderJsonWithProviders(providers: ProviderConfig[], input: ProviderJsonInput & { recordStats?: boolean }) {
  const task: ProviderTask = input.endpoint === "embeddings" ? "embedding" : "image";
  const requestId = randomUUID();
  const candidates = selectCandidates(providers, { task, model: input.model, providerId: input.providerId, strategy: input.routing });
  if (!candidates.length) throw noCandidateError(providers, input.model, task);
  const body = input.body;
  const { value, candidate, attempts, latencyMs } = await attemptCandidates(
    candidates, task, requestId,
    { fetchImpl: input.fetchImpl, sleep: input.sleep, record: input.recordStats },
    async (candidate) => {
      const adapter = adapterFor(candidate.provider.type);
      const ctx = { requestId, fetchImpl: input.fetchImpl };
      if (task === "embedding") {
        const normalized = await adapter.embeddings(candidate.provider, {
          model: candidate.model,
          input: body.input as string | string[] | number[] | number[][],
          encodingFormat: body.encoding_format as "float" | "base64" | undefined,
          dimensions: body.dimensions as number | undefined,
          user: body.user as string | undefined,
        }, ctx);
        const cost = estimateModelCost(candidate.meta, { promptTokens: normalized.usage.promptTokens, task });
        return {
          value: {
            body: {
              object: "list",
              data: normalized.data.map((item) => ({ object: "embedding", index: item.index, embedding: item.embedding })),
              model: normalized.model,
              usage: { prompt_tokens: normalized.usage.promptTokens, total_tokens: normalized.usage.totalTokens },
            } as Record<string, unknown>,
            warnings: normalized.warnings,
            promptTokens: normalized.usage.promptTokens,
            completionTokens: 0,
            costUsd: Number.isFinite(cost) ? cost : undefined,
          },
          promptTokens: normalized.usage.promptTokens,
          costUsd: Number.isFinite(cost) ? cost : undefined,
        };
      }
      const normalized = await adapter.images(candidate.provider, {
        model: candidate.model,
        prompt: String(body.prompt || ""),
        n: body.n as number | undefined,
        size: body.size as string | undefined,
        quality: body.quality as string | undefined,
        responseFormat: body.response_format as "url" | "b64_json" | undefined,
        style: body.style as string | undefined,
        background: body.background as string | undefined,
        outputFormat: body.output_format as string | undefined,
        outputCompression: body.output_compression as number | undefined,
        moderation: body.moderation as string | undefined,
        user: body.user as string | undefined,
      }, ctx);
      const cost = estimateModelCost(candidate.meta, { images: normalized.data.length || 1, task });
      return {
        value: {
          body: { created: normalized.created, data: normalized.data, ...(normalized.usage ? { usage: { prompt_tokens: normalized.usage.promptTokens, completion_tokens: normalized.usage.completionTokens, total_tokens: normalized.usage.totalTokens } } : {}) } as Record<string, unknown>,
          warnings: normalized.warnings,
          promptTokens: normalized.usage?.promptTokens || 0,
          completionTokens: normalized.usage?.completionTokens || 0,
          costUsd: Number.isFinite(cost) ? cost : undefined,
        },
        promptTokens: normalized.usage?.promptTokens || 0,
        completionTokens: normalized.usage?.completionTokens || 0,
        costUsd: Number.isFinite(cost) ? cost : undefined,
      };
    },
  );
  return {
    body: value.body,
    provider: candidate.provider.type,
    providerId: candidate.provider.id,
    model: candidate.model,
    requestId,
    attempts,
    latencyMs,
    warnings: value.warnings,
    promptTokens: value.promptTokens,
    completionTokens: value.completionTokens,
    costUsd: value.costUsd,
  };
}

/* ------------------------------------------------------------------ */
/* Catalogue, health, test-connection, discovery                       */
/* ------------------------------------------------------------------ */

export type ConfiguredModel = {
  id: string;
  object: "model";
  created: number;
  owned_by: string;
  provider: string;
  provider_id: number;
  label: string;
  display_name?: string;
  tasks: ProviderTask[];
  capabilities: ModelMeta["capabilities"];
  pricing: ModelMeta["pricing"];
  priority: number;
  is_default: boolean;
  context_window?: number;
  max_output_tokens?: number;
};

export async function listConfiguredModels(): Promise<ConfiguredModel[]> {
  const providers = await loadProviders();
  return providers.flatMap((provider) => provider.models.map((model) => {
    const meta = provider.modelMeta.find((entry) => entry.model === model) || inferredMeta(model, provider);
    return {
      id: model,
      object: "model" as const,
      created: 0,
      owned_by: provider.label,
      provider: provider.type,
      provider_id: provider.id,
      label: provider.label,
      ...(meta.displayName ? { display_name: meta.displayName } : {}),
      tasks: meta.tasks,
      capabilities: meta.capabilities,
      pricing: meta.pricing,
      priority: meta.priority,
      is_default: meta.isDefault,
      ...(meta.contextWindow ? { context_window: meta.contextWindow } : {}),
      ...(meta.maxOutputTokens ? { max_output_tokens: meta.maxOutputTokens } : {}),
    };
  })).filter((model) => model.capabilities.chat || model.capabilities.embedding || model.capabilities.image);
}

export async function getConfiguredModel(id: string): Promise<(ConfiguredModel & { providers: { provider_id: number; label: string; provider: string; is_default: boolean }[] }) | null> {
  const models = await listConfiguredModels();
  const matches = models.filter((model) => model.id === id);
  if (!matches.length) return null;
  return {
    ...matches[0],
    providers: matches.map((model) => ({ provider_id: model.provider_id, label: model.label, provider: model.provider, is_default: model.is_default })),
  };
}

export async function providerHealth() {
  const providers = await loadProviders({ enabledOnly: false });
  return providers.map((provider) => {
    const { health } = provider;
    return {
      id: provider.id,
      provider: provider.type,
      label: provider.label,
      enabled: provider.enabled,
      defaultModel: provider.defaultModel,
      failoverPriority: provider.failoverPriority,
      status: provider.enabled ? health.status : "paused",
      models: provider.models.length,
      lastCheckedAt: health.lastCheckedAt,
      lastError: health.lastError,
      lastLatencyMs: health.lastLatencyMs,
      avgLatencyMs: health.totalRequests ? Math.round(health.totalLatencyMs / health.totalRequests) : null,
      totalRequests: health.totalRequests,
      totalErrors: health.totalErrors,
      errorRate: health.totalRequests ? Number((health.totalErrors / health.totalRequests).toFixed(4)) : 0,
      consecutiveFailures: health.consecutiveFailures,
      cooldownUntil: health.cooldownUntil,
    };
  });
}

export type TestConnectionResult = {
  ok: boolean;
  provider: string;
  label: string;
  probe: "models" | "chat";
  latencyMs: number;
  model?: string;
  modelsFound?: number;
  sampleModels?: string[];
  error?: { message: string; status: number; code: string };
};

/**
 * Real probe against the upstream. Default probe lists models (no token
 * spend); probe "chat" sends a tiny completion to the default model.
 * Failures are reported honestly, never masked as success.
 */
export async function testProviderConnection(
  config: ProviderConfig,
  options: { probe?: "models" | "chat"; model?: string; fetchImpl?: typeof fetch; record?: boolean } = {},
): Promise<TestConnectionResult> {
  const probe = options.probe ?? "models";
  const requestId = randomUUID();
  const started = Date.now();
  const candidate: Candidate = {
    provider: config,
    model: options.model || config.defaultModel,
    meta: config.modelMeta.find((entry) => entry.model === (options.model || config.defaultModel)) || inferredMeta(options.model || config.defaultModel, config),
    score: 0,
    reasons: [],
  };
  try {
    const adapter = adapterFor(config.type);
    if (probe === "chat") {
      const result = await adapter.chat(config, {
        model: candidate.model,
        messages: [{ role: "user", content: "Reply with OK." }],
        maxTokens: 8,
        temperature: 0,
      }, { requestId, fetchImpl: options.fetchImpl, timeoutMs: 30_000 });
      const latencyMs = Date.now() - started;
      await recordOutcome({ candidate, task: "chat", requestId, success: true, latencyMs, promptTokens: result.usage.promptTokens, completionTokens: result.usage.completionTokens, record: options.record });
      return { ok: true, provider: config.type, label: config.label, probe, latencyMs, model: candidate.model };
    }
    const models = await adapter.listModels(config, { requestId, fetchImpl: options.fetchImpl, timeoutMs: 30_000 });
    const latencyMs = Date.now() - started;
    await recordOutcome({ candidate, task: "chat", requestId, success: true, latencyMs, record: options.record });
    return {
      ok: true, provider: config.type, label: config.label, probe, latencyMs,
      modelsFound: models.length,
      sampleModels: models.slice(0, 20).map((model) => model.id),
    };
  } catch (error) {
    const providerError = asProviderError(error, candidate, requestId);
    const latencyMs = Date.now() - started;
    await recordOutcome({ candidate, task: "chat", requestId, success: false, statusCode: providerError.status, latencyMs, errorCode: providerError.code, errorMessage: providerError.message, record: options.record });
    return {
      ok: false, provider: config.type, label: config.label, probe, latencyMs,
      error: { message: providerError.message, status: providerError.status, code: providerError.code },
    };
  }
}

export async function discoverProviderModels(
  config: ProviderConfig,
  options: { fetchImpl?: typeof fetch } = {},
): Promise<DiscoveredModel[]> {
  return adapterFor(config.type).listModels(config, { requestId: randomUUID(), fetchImpl: options.fetchImpl, timeoutMs: 30_000 });
}
