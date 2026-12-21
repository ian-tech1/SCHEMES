import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ChatInput } from "@/lib/provider";
import { contentToText, type ChatMessage, type ResponseFormat, type ToolChoice } from "@/lib/providers/types";

/**
 * OpenAI API compatibility layer: request schemas that accept the standard
 * Chat Completions / Responses / Embeddings / Images parameters (unknown
 * standard fields are accepted and ignored rather than rejected, matching
 * how real SDKs send defaults), error-envelope fidelity, and request IDs.
 *
 * Platform extensions (provider_id, conversation_id, collection_ids,
 * task_type, routing) are accepted alongside the standard fields.
 */

export function newRequestId(): string {
  return `req_${randomUUID().replace(/-/g, "")}`;
}

/** OpenAI-shaped error envelope with the correct `type` per status. */
export function openAiErrorBody(message: string, status: number, code?: string, param?: string | null) {
  const type = status === 401 ? "authentication_error"
    : status === 403 ? "permission_error"
    : status === 429 ? "rate_limit_error"
    : status >= 500 ? "server_error"
    : "invalid_request_error";
  return { error: { message: message.slice(0, 500), type, param: param ?? null, code: code || (status >= 500 ? "server_error" : "invalid_request") } };
}

export function openAiErrorResponse(message: string, status: number, code?: string, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(openAiErrorBody(message, status, code)), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

/** Map an internal/provider error to an OpenAI-shaped response, preserving status and code. */
export function errorToOpenAiResponse(error: unknown, fallbackStatus = 502, headers: Record<string, string> = {}): Response {
  const status = Number((error as { status?: number })?.status) || fallbackStatus;
  const code = (error as { code?: string })?.code;
  const message = error instanceof Error ? error.message : "Request failed.";
  // Upstream 401/403 means the configured provider credential failed, not the
  // caller's platform key: surface as a server-side provider error.
  if (status === 401 || status === 403) {
    return openAiErrorResponse(`Upstream provider authentication failed: ${message}`, 502, "provider_auth_error", headers);
  }
  return openAiErrorResponse(message, status, code, headers);
}

export function withRequestId(response: Response, requestId: string): Response {
  if (response.headers.has("x-request-id")) return response;
  const headers = new Headers(response.headers);
  headers.set("x-request-id", requestId);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/* ------------------------------------------------------------------ */
/* Chat Completions                                                    */
/* ------------------------------------------------------------------ */

const contentPartSchema = z.looseObject({
  type: z.string().min(1).max(64),
  text: z.string().max(100_000).optional(),
  image_url: z.looseObject({ url: z.string().min(1).max(2_000_000), detail: z.string().max(32).optional() }).optional(),
  input_audio: z.looseObject({ data: z.string().max(4_000_000), format: z.string().max(32) }).optional(),
});

const toolCallSchema = z.looseObject({
  id: z.string().max(200),
  type: z.literal("function").default("function"),
  function: z.looseObject({ name: z.string().min(1).max(200), arguments: z.string().max(200_000).default("") }),
});

export const chatMessageSchema = z.looseObject({
  role: z.enum(["system", "developer", "user", "assistant", "tool", "function"]),
  content: z.union([z.string().max(200_000), z.array(contentPartSchema).max(32), z.null()]).optional(),
  name: z.string().max(200).optional(),
  tool_calls: z.array(toolCallSchema).max(32).optional(),
  tool_call_id: z.string().max(200).optional(),
  function_call: z.looseObject({ name: z.string().max(200), arguments: z.string().max(200_000).default("") }).optional(),
  refusal: z.string().max(20_000).nullable().optional(),
});

const toolSchema = z.looseObject({
  type: z.literal("function"),
  function: z.looseObject({
    name: z.string().min(1).max(200),
    description: z.string().max(10_000).optional(),
    parameters: z.record(z.string(), z.unknown()).optional(),
    strict: z.boolean().optional(),
  }),
});

const responseFormatSchema = z.looseObject({
  type: z.enum(["text", "json_object", "json_schema"]),
  json_schema: z.looseObject({
    name: z.string().min(1).max(200),
    schema: z.record(z.string(), z.unknown()).optional(),
    strict: z.boolean().optional(),
    description: z.string().max(2000).optional(),
  }).optional(),
});

const toolChoiceSchema = z.union([
  z.enum(["auto", "none", "required"]),
  z.looseObject({ type: z.literal("function"), function: z.looseObject({ name: z.string().min(1).max(200) }) }),
]);

export const chatCompletionsSchema = z.looseObject({
  model: z.string().max(200).optional(),
  messages: z.array(chatMessageSchema).min(1).max(200),
  temperature: z.number().min(0).max(2).nullable().optional(),
  top_p: z.number().min(0).max(1).nullable().optional(),
  max_tokens: z.number().int().min(1).max(128_000).nullable().optional(),
  max_completion_tokens: z.number().int().min(1).max(128_000).nullable().optional(),
  stop: z.union([z.string().max(1000), z.array(z.string().max(1000)).max(16), z.null()]).optional(),
  seed: z.number().int().nullable().optional(),
  n: z.number().int().min(1).max(8).nullable().optional(),
  presence_penalty: z.number().min(-2).max(2).nullable().optional(),
  frequency_penalty: z.number().min(-2).max(2).nullable().optional(),
  logit_bias: z.record(z.string(), z.number()).nullable().optional(),
  logprobs: z.boolean().nullable().optional(),
  top_logprobs: z.number().int().min(0).max(20).nullable().optional(),
  response_format: responseFormatSchema.nullable().optional(),
  tools: z.array(toolSchema).max(128).optional(),
  tool_choice: toolChoiceSchema.optional(),
  parallel_tool_calls: z.boolean().optional(),
  user: z.string().max(500).optional(),
  reasoning_effort: z.string().max(32).nullable().optional(),
  service_tier: z.string().max(32).nullable().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
  stream: z.boolean().default(false),
  stream_options: z.looseObject({ include_usage: z.boolean().optional() }).nullable().optional(),
  // Accepted standard fields that this platform does not act on.
  modalities: z.array(z.string()).optional(),
  audio: z.unknown().optional(),
  prediction: z.unknown().optional(),
  store: z.boolean().optional(),
  // Platform extensions.
  provider_id: z.number().int().positive().optional(),
  conversation_id: z.string().uuid().optional(),
  collection_ids: z.array(z.string().uuid()).max(10).optional(),
  task_type: z.string().max(64).optional(),
  routing: z.enum(["priority", "cost", "latency", "balanced"]).optional(),
});

export type ChatCompletionsBody = z.infer<typeof chatCompletionsSchema>;

const KNOWN_CHAT_FIELDS = new Set(Object.keys(chatCompletionsSchema.shape));

export function normalizeChatRequest(body: ChatCompletionsBody): { input: Omit<ChatInput, "messages"> & { messages: ChatMessage[] }; ignoredParams: string[] } {
  const ignoredParams = Object.keys(body).filter((key) => !KNOWN_CHAT_FIELDS.has(key));
  for (const field of ["modalities", "audio", "prediction", "store"] as const) {
    if (body[field] !== undefined) ignoredParams.push(field);
  }
  if (body.response_format?.type === "json_schema" && !body.response_format.json_schema) {
    throw Object.assign(new Error("response_format.json_schema is required when type is json_schema."), { status: 400, code: "invalid_request" });
  }
  const messages = body.messages.map((message): ChatMessage => ({
    role: message.role,
    content: (message.content ?? null) as ChatMessage["content"],
    ...(message.name ? { name: message.name } : {}),
    ...(message.tool_calls?.length ? { tool_calls: message.tool_calls.map((call) => ({ id: call.id, type: "function" as const, function: { name: call.function.name, arguments: call.function.arguments } })) } : {}),
    ...(message.tool_call_id ? { tool_call_id: message.tool_call_id } : {}),
    ...(message.function_call ? { function_call: message.function_call } : {}),
  }));
  return {
    ignoredParams,
    input: {
      messages,
      model: body.model,
      providerId: body.provider_id,
      temperature: body.temperature ?? undefined,
      topP: body.top_p ?? undefined,
      maxTokens: body.max_completion_tokens ?? body.max_tokens ?? undefined,
      stop: body.stop ?? undefined,
      seed: body.seed ?? undefined,
      n: body.n ?? undefined,
      presencePenalty: body.presence_penalty ?? undefined,
      frequencyPenalty: body.frequency_penalty ?? undefined,
      logitBias: body.logit_bias ?? undefined,
      logprobs: body.logprobs ?? undefined,
      topLogprobs: body.top_logprobs ?? undefined,
      responseFormat: (body.response_format ?? undefined) as ResponseFormat | undefined,
      tools: body.tools?.map((tool) => ({ type: "function" as const, function: tool.function })),
      toolChoice: body.tool_choice as ToolChoice | undefined,
      parallelToolCalls: body.parallel_tool_calls,
      user: body.user,
      reasoningEffort: body.reasoning_effort ?? undefined,
      serviceTier: body.service_tier ?? undefined,
      metadata: body.metadata,
      streamOptions: body.stream_options ?? undefined,
      routing: body.routing,
    },
  };
}

/** Parse a JSON body with a size cap; throws OpenAI-shaped errors. */
export async function parseOpenAiJson<T>(request: Request, schema: { parse(value: unknown): T }, maxBytes = 2_000_000): Promise<T> {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    throw Object.assign(new Error("Request body is too large."), { status: 413, code: "request_too_large" });
  }
  let value: unknown;
  try { value = JSON.parse(raw); } catch {
    throw Object.assign(new Error("Request body must be valid JSON."), { status: 400, code: "invalid_json" });
  }
  try {
    return schema.parse(value);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const issue = error.issues[0];
      const param = issue?.path.join(".") || null;
      throw Object.assign(new Error(issue ? `${param || "body"}: ${issue.message}` : "Invalid request."), { status: 400, code: "invalid_request", param });
    }
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Responses API                                                       */
/* ------------------------------------------------------------------ */

const responsesInputItemSchema = z.looseObject({
  type: z.string().max(64).optional(),
  role: z.enum(["system", "developer", "user", "assistant"]).optional(),
  content: z.union([
    z.string().max(200_000),
    z.array(z.looseObject({
      type: z.string().max(64),
      text: z.string().max(200_000).optional(),
      image_url: z.string().max(2_000_000).optional(),
    })).max(32),
  ]).optional(),
  name: z.string().max(200).optional(),
  arguments: z.string().max(200_000).optional(),
  call_id: z.string().max(200).optional(),
  output: z.string().max(200_000).optional(),
});

export const responsesSchema = z.looseObject({
  model: z.string().max(200).optional(),
  input: z.union([z.string().min(1).max(200_000), z.array(responsesInputItemSchema).min(1).max(200)]),
  instructions: z.string().max(100_000).nullable().optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  top_p: z.number().min(0).max(1).nullable().optional(),
  max_output_tokens: z.number().int().min(1).max(128_000).nullable().optional(),
  stream: z.boolean().default(false),
  tools: z.array(z.looseObject({
    type: z.string().max(64),
    name: z.string().max(200).optional(),
    description: z.string().max(10_000).optional(),
    parameters: z.record(z.string(), z.unknown()).optional(),
    strict: z.boolean().optional(),
    function: z.looseObject({ name: z.string().max(200), description: z.string().max(10_000).optional(), parameters: z.record(z.string(), z.unknown()).optional() }).optional(),
  })).max(128).optional(),
  tool_choice: z.union([z.string().max(64), z.looseObject({ type: z.string().max(64), name: z.string().max(200).optional() })]).optional(),
  parallel_tool_calls: z.boolean().optional(),
  text: z.looseObject({
    format: z.looseObject({
      type: z.enum(["text", "json_object", "json_schema"]),
      name: z.string().max(200).optional(),
      schema: z.record(z.string(), z.unknown()).optional(),
      strict: z.boolean().optional(),
    }).optional(),
  }).nullable().optional(),
  reasoning: z.looseObject({ effort: z.string().max(32).optional() }).nullable().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
  user: z.string().max(500).optional(),
  previous_response_id: z.string().max(200).nullable().optional(),
  store: z.boolean().optional(),
  truncation: z.string().max(32).optional(),
  provider_id: z.number().int().positive().optional(),
  routing: z.enum(["priority", "cost", "latency", "balanced"]).optional(),
});

export type ResponsesBody = z.infer<typeof responsesSchema>;

/**
 * Response IDs encode the platform conversation UUID (`resp_<32 hex>`), so
 * previous_response_id continues the stored conversation without a separate
 * responses table.
 */
export function conversationIdToResponseId(conversationId: string): string {
  return `resp_${conversationId.replace(/-/g, "")}`;
}

export function responseIdToConversationId(responseId: string): string | null {
  const match = /^resp_([0-9a-f]{32})$/i.exec(responseId.trim());
  if (!match) return null;
  const hex = match[1].toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function responsesToChatBody(body: ResponsesBody): ChatCompletionsBody {
  const messages: ChatMessage[] = [];
  if (body.instructions) messages.push({ role: "system", content: body.instructions });
  if (typeof body.input === "string") {
    messages.push({ role: "user", content: body.input });
  } else {
    for (const item of body.input) {
      if (item.type === "function_call") {
        messages.push({ role: "assistant", content: null, tool_calls: [{ id: item.call_id || "", type: "function", function: { name: item.name || "", arguments: item.arguments || "" } }] });
      } else if (item.type === "function_call_output") {
        messages.push({ role: "tool", content: item.output || "", tool_call_id: item.call_id || "" });
      } else if (item.type === "reasoning") {
        continue;
      } else {
        const content = typeof item.content === "string" || item.content === undefined
          ? (item.content ?? "")
          : item.content.map((part) => part.type === "input_image" && part.image_url
              ? { type: "image_url" as const, image_url: { url: part.image_url } }
              : { type: "text" as const, text: part.text || "" });
        messages.push({ role: item.role || "user", content });
      }
    }
  }
  const tools = (body.tools || []).filter((tool) => tool.type === "function").map((tool) => ({
    type: "function" as const,
    function: tool.function || { name: tool.name || "", description: tool.description, parameters: tool.parameters, strict: tool.strict },
  }));
  const format = body.text?.format;
  const responseFormat = !format || format.type === "text" ? undefined
    : format.type === "json_object" ? { type: "json_object" as const }
    : { type: "json_schema" as const, json_schema: { name: format.name || "response", schema: format.schema, strict: format.strict } };
  const toolChoice = typeof body.tool_choice === "string"
    ? (["auto", "none", "required"].includes(body.tool_choice) ? body.tool_choice as "auto" | "none" | "required" : undefined)
    : body.tool_choice?.name ? { type: "function" as const, function: { name: body.tool_choice.name } } : undefined;
  const conversationId = body.previous_response_id ? responseIdToConversationId(body.previous_response_id) : null;
  if (body.previous_response_id && !conversationId) {
    throw Object.assign(new Error("previous_response_id was not issued by this platform."), { status: 400, code: "invalid_request", param: "previous_response_id" });
  }
  return chatCompletionsSchema.parse({
    model: body.model,
    messages,
    temperature: body.temperature ?? undefined,
    top_p: body.top_p ?? undefined,
    max_completion_tokens: body.max_output_tokens ?? undefined,
    stream: body.stream,
    tools: tools.length ? tools : undefined,
    tool_choice: toolChoice,
    parallel_tool_calls: body.parallel_tool_calls,
    response_format: responseFormat,
    reasoning_effort: body.reasoning?.effort,
    metadata: body.metadata,
    user: body.user,
    provider_id: body.provider_id,
    conversation_id: conversationId ?? undefined,
    routing: body.routing,
  });
}

type ChatCompletionJson = {
  id: string;
  model: string;
  conversation_id?: string;
  choices: { message: { content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] }; finish_reason: string }[];
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number; estimated_cost_usd?: number };
  provider?: string;
};

export function chatToResponsesObject(chat: ChatCompletionJson, request: ResponsesBody) {
  const choice = chat.choices[0];
  const output: Record<string, unknown>[] = [];
  for (const call of choice?.message.tool_calls || []) {
    output.push({ type: "function_call", id: `fc_${call.id.replace(/^call_/, "")}`, call_id: call.id, name: call.function.name, arguments: call.function.arguments, status: "completed" });
  }
  const text = choice?.message.content ?? "";
  if (text || !output.length) {
    output.push({
      type: "message",
      id: `msg_${randomUUID().replace(/-/g, "").slice(0, 24)}`,
      status: "completed",
      role: "assistant",
      content: [{ type: "output_text", text, annotations: [] }],
    });
  }
  return {
    id: chat.conversation_id ? conversationIdToResponseId(chat.conversation_id) : `resp_${randomUUID().replace(/-/g, "")}`,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    model: chat.model,
    output,
    output_text: text,
    instructions: request.instructions ?? null,
    max_output_tokens: request.max_output_tokens ?? null,
    parallel_tool_calls: request.parallel_tool_calls ?? true,
    previous_response_id: request.previous_response_id ?? null,
    reasoning: request.reasoning ?? null,
    store: false,
    temperature: request.temperature ?? null,
    text: request.text ?? { format: { type: "text" } },
    tool_choice: request.tool_choice ?? "auto",
    tools: request.tools ?? [],
    top_p: request.top_p ?? null,
    truncation: request.truncation ?? "disabled",
    usage: chat.usage ? {
      input_tokens: chat.usage.prompt_tokens,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: chat.usage.completion_tokens,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: chat.usage.total_tokens,
      ...(chat.usage.estimated_cost_usd !== undefined ? { estimated_cost_usd: chat.usage.estimated_cost_usd } : {}),
    } : null,
    metadata: request.metadata ?? {},
    ...(chat.provider ? { provider: chat.provider } : {}),
  };
}

export { contentToText };
