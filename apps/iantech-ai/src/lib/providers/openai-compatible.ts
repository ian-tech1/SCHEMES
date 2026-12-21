import { extraHeaders, fetchEventStream, fetchJson, joinUrl } from "./http";
import type {
  AdapterContext, ChatRequest, DiscoveredModel, EmbeddingsRequest, ImagesRequest,
  NormalizedChat, NormalizedEmbeddings, NormalizedImages, ProviderAdapter, ProviderConfig, StreamChunk,
} from "./types";

/**
 * OpenAI-compatible adapter: covers OpenAI, DeepSeek, Groq, OpenRouter and
 * any custom endpoint speaking the Chat Completions contract. Standard
 * parameters pass through unchanged.
 */

function headers(config: ProviderConfig, ctx: AdapterContext): Record<string, string> {
  return {
    authorization: `Bearer ${config.apiKey}`,
    "content-type": "application/json",
    "x-request-id": ctx.requestId,
    ...(config.config.organization ? { "openai-organization": config.config.organization } : {}),
    ...(config.config.project ? { "openai-project": config.config.project } : {}),
    ...extraHeaders(config),
  };
}

export function openAiChatBody(request: ChatRequest, stream: boolean): Record<string, unknown> {
  return {
    model: request.model,
    messages: request.messages,
    ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    ...(request.topP !== undefined ? { top_p: request.topP } : {}),
    ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
    ...(request.stop !== undefined ? { stop: request.stop } : {}),
    ...(request.seed !== undefined ? { seed: request.seed } : {}),
    ...(request.n !== undefined ? { n: request.n } : {}),
    ...(request.presencePenalty !== undefined ? { presence_penalty: request.presencePenalty } : {}),
    ...(request.frequencyPenalty !== undefined ? { frequency_penalty: request.frequencyPenalty } : {}),
    ...(request.logitBias !== undefined ? { logit_bias: request.logitBias } : {}),
    ...(request.logprobs !== undefined ? { logprobs: request.logprobs } : {}),
    ...(request.topLogprobs !== undefined ? { top_logprobs: request.topLogprobs } : {}),
    ...(request.responseFormat !== undefined ? { response_format: request.responseFormat } : {}),
    ...(request.tools?.length ? { tools: request.tools } : {}),
    ...(request.toolChoice !== undefined ? { tool_choice: request.toolChoice } : {}),
    ...(request.parallelToolCalls !== undefined ? { parallel_tool_calls: request.parallelToolCalls } : {}),
    ...(request.user !== undefined ? { user: request.user } : {}),
    ...(request.reasoningEffort !== undefined ? { reasoning_effort: request.reasoningEffort } : {}),
    ...(request.serviceTier !== undefined ? { service_tier: request.serviceTier } : {}),
    ...(request.metadata !== undefined ? { metadata: request.metadata } : {}),
    ...(stream ? { stream: true, stream_options: { include_usage: request.streamOptions?.include_usage ?? true } } : {}),
  };
}

type UpstreamChat = {
  id?: string;
  model?: string;
  choices?: { index?: number; message?: { content?: string | null; tool_calls?: NormalizedChat["choices"][number]["message"]["tool_calls"]; refusal?: string | null }; finish_reason?: string | null; logprobs?: unknown }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } & Record<string, unknown>;
};

function normalizeUsage(usage: UpstreamChat["usage"]) {
  const promptTokens = Number(usage?.prompt_tokens || 0);
  const completionTokens = Number(usage?.completion_tokens || 0);
  return { promptTokens, completionTokens, totalTokens: Number(usage?.total_tokens || promptTokens + completionTokens), raw: usage as Record<string, unknown> | undefined };
}

export const openAiCompatibleAdapter: ProviderAdapter = {
  type: "openai-compatible",

  async chat(config, request, ctx) {
    const body = await fetchJson<UpstreamChat>(config, joinUrl(config.baseUrl, "chat/completions"), {
      method: "POST", headers: headers(config, ctx), body: openAiChatBody(request, false),
    }, ctx, request.model);
    const choices = (body.choices || []).map((choice, position) => ({
      index: choice.index ?? position,
      message: {
        role: "assistant" as const,
        content: choice.message?.content ?? null,
        ...(choice.message?.tool_calls?.length ? { tool_calls: choice.message.tool_calls } : {}),
        ...(choice.message?.refusal ? { refusal: choice.message.refusal } : {}),
      },
      finishReason: choice.finish_reason || "stop",
      ...(choice.logprobs !== undefined ? { logprobs: choice.logprobs } : {}),
    }));
    if (!choices.length) throw Object.assign(new Error("The provider response did not contain any choices."), { status: 502, code: "provider_error" });
    return { id: body.id || ctx.requestId, model: body.model || request.model, choices, usage: normalizeUsage(body.usage), raw: body, warnings: [] };
  },

  async chatStream(config, request, ctx) {
    const events = await fetchEventStream(config, joinUrl(config.baseUrl, "chat/completions"), {
      headers: headers(config, ctx), body: openAiChatBody(request, true),
    }, ctx, request.model);
    return (async function* (): AsyncIterable<StreamChunk> {
      for await (const { data } of events) {
        if (data === "[DONE]") return;
        let parsed: {
          id?: string; model?: string;
          choices?: { index?: number; delta?: { role?: string; content?: string; tool_calls?: unknown[]; refusal?: string }; finish_reason?: string | null; logprobs?: unknown }[];
          usage?: UpstreamChat["usage"];
        };
        try { parsed = JSON.parse(data); } catch { continue; }
        yield {
          id: parsed.id || ctx.requestId,
          model: parsed.model || request.model,
          choices: (parsed.choices || []).map((choice, position) => ({
            index: choice.index ?? position,
            delta: choice.delta || {},
            finishReason: choice.finish_reason ?? null,
            ...(choice.logprobs !== undefined ? { logprobs: choice.logprobs } : {}),
          })),
          ...(parsed.usage ? { usage: normalizeUsage(parsed.usage) } : {}),
        };
      }
    })();
  },

  async embeddings(config, request: EmbeddingsRequest, ctx) {
    const body = await fetchJson<{ model?: string; data?: { index?: number; embedding: number[] | string }[]; usage?: UpstreamChat["usage"] }>(
      config, joinUrl(config.baseUrl, "embeddings"),
      { method: "POST", headers: headers(config, ctx), body: { model: request.model, input: request.input, ...(request.encodingFormat ? { encoding_format: request.encodingFormat } : {}), ...(request.dimensions ? { dimensions: request.dimensions } : {}), ...(request.user ? { user: request.user } : {}) } },
      ctx, request.model,
    );
    return {
      model: body.model || request.model,
      data: (body.data || []).map((item, position) => ({ index: item.index ?? position, embedding: item.embedding })),
      usage: normalizeUsage(body.usage),
      raw: body,
      warnings: [],
    } satisfies NormalizedEmbeddings;
  },

  async images(config, request: ImagesRequest, ctx) {
    const body = await fetchJson<{ created?: number; data?: NormalizedImages["data"]; usage?: UpstreamChat["usage"] }>(
      config, joinUrl(config.baseUrl, "images/generations"),
      { method: "POST", headers: headers(config, ctx), body: { model: request.model, prompt: request.prompt, ...(request.n ? { n: request.n } : {}), ...(request.size ? { size: request.size } : {}), ...(request.quality ? { quality: request.quality } : {}), ...(request.responseFormat ? { response_format: request.responseFormat } : {}), ...(request.style ? { style: request.style } : {}), ...(request.background ? { background: request.background } : {}), ...(request.outputFormat ? { output_format: request.outputFormat } : {}), ...(request.outputCompression !== undefined ? { output_compression: request.outputCompression } : {}), ...(request.moderation ? { moderation: request.moderation } : {}), ...(request.user ? { user: request.user } : {}) } },
      ctx, request.model,
    );
    return { created: body.created || Math.floor(Date.now() / 1000), data: body.data || [], ...(body.usage ? { usage: normalizeUsage(body.usage) } : {}), raw: body, warnings: [] };
  },

  async listModels(config, ctx) {
    const body = await fetchJson<{ data?: { id: string; created?: number; owned_by?: string }[] }>(
      config, joinUrl(config.baseUrl, "models"), { method: "GET", headers: headers(config, ctx) }, ctx, "",
    );
    return (body.data || []).filter((model) => model.id).map((model): DiscoveredModel => ({
      id: model.id, created: model.created, ownedBy: model.owned_by,
    }));
  },
};
