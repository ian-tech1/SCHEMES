/**
 * Shared types for the multi-provider engine.
 *
 * The internal chat representation is deliberately OpenAI-shaped (roles,
 * content parts, tool calls) so the OpenAI-compatible adapter is a thin
 * passthrough and the Anthropic / Gemini adapters translate to and from it.
 */

export type ProviderType = "openai-compatible" | "anthropic" | "gemini";
export const PROVIDER_TYPES: ProviderType[] = ["openai-compatible", "anthropic", "gemini"];

export type ProviderTask = "chat" | "embedding" | "image" | "document";
export const PROVIDER_TASKS: ProviderTask[] = ["chat", "embedding", "image", "document"];

/** Non-secret per-provider options stored in provider_settings.config (JSONB). */
export type ProviderConfigOptions = {
  /** Anthropic: value for the anthropic-version header. */
  anthropicVersion?: string;
  /** Gemini: API version segment, e.g. "v1beta" (default) or "v1". */
  apiVersion?: string;
  /** OpenAI-compatible: OpenAI-Organization header. */
  organization?: string;
  /** OpenAI-compatible: OpenAI-Project header. */
  project?: string;
  /** Extra non-secret headers (e.g. OpenRouter HTTP-Referer / X-Title). Auth headers are rejected on save. */
  extraHeaders?: Record<string, string>;
};

export type ModelCapabilities = {
  chat: boolean;
  embedding: boolean;
  image: boolean;
  vision: boolean;
  tools: boolean;
  json: boolean;
  streaming: boolean;
};

export type ModelPricing = {
  /** USD per 1M input tokens. */
  inputPerMillion?: number;
  /** USD per 1M output tokens. */
  outputPerMillion?: number;
  /** USD per 1M embedding input tokens (defaults to inputPerMillion). */
  embeddingPerMillion?: number;
  /** USD per generated image. */
  imagePerUnit?: number;
};

export type ModelMeta = {
  model: string;
  displayName?: string;
  tasks: ProviderTask[];
  capabilities: ModelCapabilities;
  pricing: ModelPricing;
  /** Lower runs first within the same provider. */
  priority: number;
  isDefault: boolean;
  enabled: boolean;
  contextWindow?: number;
  maxOutputTokens?: number;
  source: "manual" | "discovered" | "inferred";
};

export type ProviderHealthState = {
  status: "unknown" | "healthy" | "degraded" | "cooldown" | "error";
  consecutiveFailures: number;
  cooldownUntil: string | null;
  lastCheckedAt: string | null;
  lastError: string;
  lastLatencyMs: number | null;
  totalRequests: number;
  totalErrors: number;
  totalLatencyMs: number;
};

/** A configured upstream, with its credential decrypted (server-side only). */
export type ProviderConfig = {
  id: number;
  type: ProviderType;
  /** Legacy column name; equals `type`. Kept for response compatibility. */
  provider: string;
  label: string;
  baseUrl: string;
  apiKey: string;
  models: string[];
  defaultModel: string;
  failoverPriority: number;
  enabled: boolean;
  config: ProviderConfigOptions;
  modelMeta: ModelMeta[];
  health: ProviderHealthState;
};

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: string } }
  | { type: "input_audio"; input_audio: { data: string; format: string } }
  | { type: string; [key: string]: unknown };

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatMessage = {
  role: "system" | "developer" | "user" | "assistant" | "tool" | "function";
  content: string | ContentPart[] | null;
  name?: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  function_call?: { name: string; arguments: string };
  refusal?: string | null;
};

export type ChatTool = {
  type: "function";
  function: { name: string; description?: string; parameters?: Record<string, unknown>; strict?: boolean };
};

export type ToolChoice =
  | "auto"
  | "none"
  | "required"
  | { type: "function"; function: { name: string } };

export type ResponseFormat =
  | { type: "text" }
  | { type: "json_object" }
  | { type: "json_schema"; json_schema: { name: string; schema?: Record<string, unknown>; strict?: boolean; description?: string } };

export type ChatRequest = {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  stop?: string | string[];
  seed?: number;
  n?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  logitBias?: Record<string, number>;
  logprobs?: boolean;
  topLogprobs?: number;
  responseFormat?: ResponseFormat;
  tools?: ChatTool[];
  toolChoice?: ToolChoice;
  parallelToolCalls?: boolean;
  user?: string;
  reasoningEffort?: string;
  serviceTier?: string;
  metadata?: Record<string, string>;
  streamOptions?: { include_usage?: boolean };
};

export type NormalizedChoice = {
  index: number;
  message: { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; refusal?: string | null };
  finishReason: string;
  logprobs?: unknown;
};

export type NormalizedUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Upstream usage object, when available, for detail passthrough. */
  raw?: Record<string, unknown>;
};

export type NormalizedChat = {
  id: string;
  model: string;
  choices: NormalizedChoice[];
  usage: NormalizedUsage;
  raw: unknown;
  /** Standard params this adapter could not honour and dropped. */
  warnings: string[];
};

export type StreamChunk = {
  id: string;
  model: string;
  choices: {
    index: number;
    delta: { role?: string; content?: string; tool_calls?: unknown[]; refusal?: string };
    finishReason: string | null;
    logprobs?: unknown;
  }[];
  usage?: NormalizedUsage;
};

export type EmbeddingsRequest = {
  model: string;
  input: string | string[] | number[] | number[][];
  encodingFormat?: "float" | "base64";
  dimensions?: number;
  user?: string;
};

export type NormalizedEmbeddings = {
  model: string;
  data: { index: number; embedding: number[] | string }[];
  usage: NormalizedUsage;
  raw: unknown;
  warnings: string[];
};

export type ImagesRequest = {
  model: string;
  prompt: string;
  n?: number;
  size?: string;
  quality?: string;
  responseFormat?: "url" | "b64_json";
  style?: string;
  background?: string;
  outputFormat?: string;
  outputCompression?: number;
  moderation?: string;
  user?: string;
};

export type NormalizedImages = {
  created: number;
  data: { url?: string; b64_json?: string; revised_prompt?: string }[];
  usage?: NormalizedUsage;
  raw: unknown;
  warnings: string[];
};

export type DiscoveredModel = {
  id: string;
  displayName?: string;
  tasks?: ProviderTask[];
  capabilities?: Partial<ModelCapabilities>;
  contextWindow?: number;
  maxOutputTokens?: number;
  created?: number;
  ownedBy?: string;
};

export type AdapterContext = {
  requestId: string;
  /** Injectable for tests; production uses the SSRF-pinned dispatcher fetch. */
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export interface ProviderAdapter {
  type: ProviderType;
  chat(config: ProviderConfig, request: ChatRequest, ctx: AdapterContext): Promise<NormalizedChat>;
  chatStream(config: ProviderConfig, request: ChatRequest, ctx: AdapterContext): Promise<AsyncIterable<StreamChunk>>;
  embeddings(config: ProviderConfig, request: EmbeddingsRequest, ctx: AdapterContext): Promise<NormalizedEmbeddings>;
  images(config: ProviderConfig, request: ImagesRequest, ctx: AdapterContext): Promise<NormalizedImages>;
  listModels(config: ProviderConfig, ctx: AdapterContext): Promise<DiscoveredModel[]>;
}

export class ProviderError extends Error {
  status: number;
  code: string;
  provider: string;
  model: string;
  requestId: string;
  retryAfterMs?: number;
  constructor(message: string, opts: { status?: number; code?: string; provider?: string; model?: string; requestId?: string; retryAfterMs?: number } = {}) {
    super(message.slice(0, 500));
    this.name = "ProviderError";
    this.status = opts.status ?? 502;
    this.code = opts.code ?? "provider_error";
    this.provider = opts.provider ?? "";
    this.model = opts.model ?? "";
    this.requestId = opts.requestId ?? "";
    this.retryAfterMs = opts.retryAfterMs;
  }
}

export function unsupported(provider: string, feature: string, model = ""): ProviderError {
  return new ProviderError(`Provider type "${provider}" does not support ${feature}.`, {
    status: 400,
    code: "unsupported_capability",
    provider,
    model,
  });
}

/** Flatten message content to plain text (storage, titles, knowledge queries). */
export function contentToText(content: ChatMessage["content"]): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (part.type === "text" && typeof (part as { text?: unknown }).text === "string") return (part as { text: string }).text;
      if (part.type === "image_url") return "[image]";
      if (part.type === "input_audio") return "[audio]";
      return "";
    })
    .filter(Boolean)
    .join("\n");
}
