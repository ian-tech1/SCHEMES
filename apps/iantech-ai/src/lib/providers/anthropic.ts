import { extraHeaders, fetchEventStream, fetchJson, joinUrl, stripVersionSuffix } from "./http";
import {
  ProviderError, contentToText, unsupported,
  type AdapterContext, type ChatMessage, type ChatRequest, type DiscoveredModel,
  type NormalizedChat, type ProviderAdapter, type ProviderConfig, type StreamChunk, type ToolCall,
} from "./types";

/**
 * Native Anthropic Messages adapter. Translates the internal OpenAI-shaped
 * request to /v1/messages (system prompt, content blocks, tool_use /
 * tool_result, streaming events) and back.
 */

function base(config: ProviderConfig): string {
  return stripVersionSuffix(config.baseUrl, ["v1"]);
}

function headers(config: ProviderConfig, ctx: AdapterContext): Record<string, string> {
  return {
    "x-api-key": config.apiKey,
    "anthropic-version": config.config.anthropicVersion || "2023-06-01",
    "content-type": "application/json",
    "x-request-id": ctx.requestId,
    ...extraHeaders(config),
  };
}

type Block = Record<string, unknown>;

function imageBlock(url: string): Block {
  const dataUri = /^data:([^;,]+);base64,(.+)$/s.exec(url);
  if (dataUri) return { type: "image", source: { type: "base64", media_type: dataUri[1], data: dataUri[2] } };
  if (/^https:\/\//i.test(url)) return { type: "image", source: { type: "url", url } };
  throw new ProviderError("Anthropic image inputs must be an https URL or a base64 data URI.", { status: 400, code: "invalid_request", provider: "anthropic" });
}

function messageBlocks(message: ChatMessage): Block[] {
  const blocks: Block[] = [];
  if (Array.isArray(message.content)) {
    for (const part of message.content) {
      if (part.type === "text") blocks.push({ type: "text", text: (part as { text: string }).text });
      else if (part.type === "image_url") blocks.push(imageBlock((part as { image_url: { url: string } }).image_url.url));
      else throw new ProviderError(`Anthropic does not support content part type "${part.type}".`, { status: 400, code: "unsupported_capability", provider: "anthropic" });
    }
  } else if (typeof message.content === "string" && message.content) {
    blocks.push({ type: "text", text: message.content });
  }
  for (const call of message.tool_calls || []) {
    let input: unknown = {};
    try { input = JSON.parse(call.function.arguments || "{}"); } catch { input = {}; }
    blocks.push({ type: "tool_use", id: call.id, name: call.function.name, input });
  }
  if (!blocks.length) blocks.push({ type: "text", text: "" });
  return blocks;
}

export function anthropicChatBody(request: ChatRequest, stream: boolean): { body: Record<string, unknown>; warnings: string[] } {
  const warnings: string[] = [];
  if (request.n !== undefined && request.n > 1) throw new ProviderError("Anthropic does not support n > 1.", { status: 400, code: "unsupported_capability", provider: "anthropic", model: request.model });
  for (const [value, name] of [[request.seed, "seed"], [request.presencePenalty, "presence_penalty"], [request.frequencyPenalty, "frequency_penalty"], [request.logitBias, "logit_bias"], [request.logprobs, "logprobs"], [request.user, "user"], [request.reasoningEffort, "reasoning_effort"]] as const) {
    if (value !== undefined) warnings.push(name);
  }
  const systemParts: string[] = [];
  const messages: { role: "user" | "assistant"; content: Block[] }[] = [];
  for (const message of request.messages) {
    if (message.role === "system" || message.role === "developer") {
      const text = contentToText(message.content);
      if (text) systemParts.push(text);
    } else if (message.role === "tool" || message.role === "function") {
      messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: message.tool_call_id || message.name || "", content: contentToText(message.content) }] });
    } else {
      messages.push({ role: message.role, content: messageBlocks(message) });
    }
  }
  if (!messages.length) throw new ProviderError("Anthropic requires at least one user or assistant message.", { status: 400, code: "invalid_request", provider: "anthropic" });
  if (request.responseFormat?.type === "json_object") {
    systemParts.push("Respond with exactly one valid JSON object and no other text.");
  } else if (request.responseFormat?.type === "json_schema") {
    const schema = request.responseFormat.json_schema.schema;
    systemParts.push(`Respond with exactly one valid JSON object and no other text${schema ? `, conforming to this JSON Schema:\n${JSON.stringify(schema)}` : ""}.`);
    warnings.push("response_format.json_schema (enforced by instruction, not natively)");
  }
  const toolChoice = request.toolChoice === undefined ? undefined
    : request.toolChoice === "auto" ? { type: "auto" }
    : request.toolChoice === "none" ? { type: "none" }
    : request.toolChoice === "required" ? { type: "any" }
    : { type: "tool", name: request.toolChoice.function.name };
  return {
    warnings,
    body: {
      model: request.model,
      max_tokens: request.maxTokens ?? 4096,
      messages,
      ...(systemParts.length ? { system: systemParts.join("\n\n") } : {}),
      ...(request.temperature !== undefined ? { temperature: Math.min(1, Math.max(0, request.temperature)) } : {}),
      ...(request.topP !== undefined ? { top_p: request.topP } : {}),
      ...(request.stop !== undefined ? { stop_sequences: Array.isArray(request.stop) ? request.stop : [request.stop] } : {}),
      ...(request.tools?.length ? { tools: request.tools.map((tool) => ({ name: tool.function.name, description: tool.function.description || "", input_schema: tool.function.parameters || { type: "object", properties: {} } })) } : {}),
      ...(toolChoice ? { tool_choice: toolChoice } : {}),
      ...(request.metadata ? { metadata: { user_id: request.metadata.user_id || undefined } } : {}),
      ...(stream ? { stream: true } : {}),
    },
  };
}

const FINISH_REASONS: Record<string, string> = { end_turn: "stop", stop_sequence: "stop", max_tokens: "length", tool_use: "tool_calls", refusal: "content_filter" };

type AnthropicMessage = {
  id?: string; model?: string; stop_reason?: string;
  content?: { type: string; text?: string; id?: string; name?: string; input?: unknown }[];
  usage?: { input_tokens?: number; output_tokens?: number };
};

export const anthropicAdapter: ProviderAdapter = {
  type: "anthropic",

  async chat(config, request, ctx) {
    const { body, warnings } = anthropicChatBody(request, false);
    const result = await fetchJson<AnthropicMessage>(config, joinUrl(base(config), "v1/messages"), {
      method: "POST", headers: headers(config, ctx), body,
    }, ctx, request.model);
    const text = (result.content || []).filter((block) => block.type === "text").map((block) => block.text || "").join("");
    const toolCalls: ToolCall[] = (result.content || []).filter((block) => block.type === "tool_use").map((block) => ({
      id: block.id || "", type: "function", function: { name: block.name || "", arguments: JSON.stringify(block.input ?? {}) },
    }));
    const promptTokens = Number(result.usage?.input_tokens || 0);
    const completionTokens = Number(result.usage?.output_tokens || 0);
    return {
      id: result.id || ctx.requestId,
      model: result.model || request.model,
      choices: [{ index: 0, message: { role: "assistant", content: text || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) }, finishReason: FINISH_REASONS[result.stop_reason || ""] || "stop" }],
      usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens, raw: result.usage as Record<string, unknown> | undefined },
      raw: result,
      warnings,
    } satisfies NormalizedChat;
  },

  async chatStream(config, request, ctx) {
    const { body } = anthropicChatBody(request, true);
    const events = await fetchEventStream(config, joinUrl(base(config), "v1/messages"), { headers: headers(config, ctx), body }, ctx, request.model);
    return (async function* (): AsyncIterable<StreamChunk> {
      let id = ctx.requestId;
      let model = request.model;
      let promptTokens = 0;
      let completionTokens = 0;
      const toolIndexByBlock = new Map<number, number>();
      let nextToolIndex = 0;
      for await (const { event, data } of events) {
        let parsed: {
          type?: string;
          error?: { message?: string };
          message?: { id?: string; model?: string; usage?: { input_tokens?: number } };
          content_block?: { type?: string; id?: string; name?: string };
          index?: number;
          delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string };
          usage?: { output_tokens?: number };
        };
        try { parsed = JSON.parse(data); } catch { continue; }
        if (event === "error" || parsed.type === "error") {
          throw new ProviderError(parsed.error?.message || "Anthropic stream error.", { status: 502, code: "provider_error", provider: "anthropic", model });
        }
        if (parsed.type === "message_start") {
          id = parsed.message?.id || id;
          model = parsed.message?.model || model;
          promptTokens = Number(parsed.message?.usage?.input_tokens || 0);
          yield { id, model, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finishReason: null }] };
        } else if (parsed.type === "content_block_start" && parsed.content_block?.type === "tool_use") {
          const toolIndex = nextToolIndex++;
          toolIndexByBlock.set(Number(parsed.index || 0), toolIndex);
          yield { id, model, choices: [{ index: 0, delta: { tool_calls: [{ index: toolIndex, id: parsed.content_block.id, type: "function", function: { name: parsed.content_block.name, arguments: "" } }] }, finishReason: null }] };
        } else if (parsed.type === "content_block_delta") {
          if (parsed.delta?.type === "text_delta") {
            yield { id, model, choices: [{ index: 0, delta: { content: parsed.delta.text || "" }, finishReason: null }] };
          } else if (parsed.delta?.type === "input_json_delta") {
            const toolIndex = toolIndexByBlock.get(Number(parsed.index || 0)) ?? 0;
            yield { id, model, choices: [{ index: 0, delta: { tool_calls: [{ index: toolIndex, function: { arguments: parsed.delta.partial_json || "" } }] }, finishReason: null }] };
          }
        } else if (parsed.type === "message_delta") {
          completionTokens = Number(parsed.usage?.output_tokens || completionTokens);
          yield {
            id, model,
            choices: [{ index: 0, delta: {}, finishReason: FINISH_REASONS[parsed.delta?.stop_reason || ""] || "stop" }],
            usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
          };
        }
      }
    })();
  },

  async embeddings(config, request) {
    throw unsupported("anthropic", "embeddings (use an OpenAI-compatible or Gemini provider)", request.model);
  },

  async images(config, request) {
    throw unsupported("anthropic", "image generation (use an OpenAI-compatible or Gemini provider)", request.model);
  },

  async listModels(config, ctx) {
    const body = await fetchJson<{ data?: { id: string; display_name?: string; created_at?: string }[] }>(
      config, joinUrl(base(config), "v1/models?limit=1000"), { method: "GET", headers: headers(config, ctx) }, ctx, "",
    );
    return (body.data || []).filter((model) => model.id).map((model): DiscoveredModel => ({
      id: model.id,
      displayName: model.display_name,
      tasks: ["chat", "document"],
      capabilities: { chat: true, embedding: false, image: false, vision: true, tools: true, json: true, streaming: true },
      created: model.created_at ? Math.floor(new Date(model.created_at).getTime() / 1000) : undefined,
      ownedBy: "anthropic",
    }));
  },
};
