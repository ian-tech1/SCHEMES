import { extraHeaders, fetchEventStream, fetchJson, joinUrl, stripVersionSuffix } from "./http";
import { inferCapabilities, inferTasks } from "./routing";
import {
  ProviderError, contentToText,
  type AdapterContext, type ChatMessage, type ChatRequest, type DiscoveredModel, type EmbeddingsRequest,
  type ImagesRequest, type NormalizedChat, type ProviderAdapter, type ProviderConfig, type StreamChunk, type ToolCall,
} from "./types";

/**
 * Native Google Gemini adapter (AI Studio / generativelanguage API):
 * generateContent + streamGenerateContent for chat, embedContent /
 * batchEmbedContents for embeddings, Imagen predict + Gemini image models
 * for image generation, and the models list for discovery.
 */

function apiVersion(config: ProviderConfig): string {
  const version = config.config.apiVersion || "v1beta";
  return /^[a-z0-9]+$/i.test(version) ? version : "v1beta";
}

function base(config: ProviderConfig): string {
  return stripVersionSuffix(config.baseUrl, ["v1beta", "v1"]);
}

function headers(config: ProviderConfig, ctx: AdapterContext): Record<string, string> {
  return {
    "x-goog-api-key": config.apiKey,
    "content-type": "application/json",
    "x-request-id": ctx.requestId,
    ...extraHeaders(config),
  };
}

function modelPath(config: ProviderConfig, model: string, action: string): URL {
  const clean = model.replace(/^models\//, "");
  return joinUrl(base(config), `${apiVersion(config)}/models/${encodeURIComponent(clean)}:${action}`);
}

/** Gemini's schema dialect rejects several JSON Schema keywords; strip them recursively. */
export function sanitizeGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(sanitizeGeminiSchema);
  if (!schema || typeof schema !== "object") return schema;
  const drop = new Set(["additionalProperties", "$schema", "$id", "examples", "default", "exclusiveMinimum", "exclusiveMaximum", "const"]);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (drop.has(key)) continue;
    out[key] = key === "type" && typeof value === "string" ? value.toUpperCase() : sanitizeGeminiSchema(value);
  }
  return out;
}

type Part = Record<string, unknown>;

function contentParts(message: ChatMessage): Part[] {
  const parts: Part[] = [];
  if (Array.isArray(message.content)) {
    for (const part of message.content) {
      if (part.type === "text") parts.push({ text: (part as { text: string }).text });
      else if (part.type === "image_url") {
        const url = (part as { image_url: { url: string } }).image_url.url;
        const dataUri = /^data:([^;,]+);base64,(.+)$/s.exec(url);
        if (dataUri) parts.push({ inlineData: { mimeType: dataUri[1], data: dataUri[2] } });
        else throw new ProviderError("Gemini image inputs must be base64 data URIs in this release (remote URLs need the Files API).", { status: 400, code: "unsupported_capability", provider: "gemini" });
      } else {
        throw new ProviderError(`Gemini does not support content part type "${part.type}".`, { status: 400, code: "unsupported_capability", provider: "gemini" });
      }
    }
  } else if (typeof message.content === "string" && message.content) {
    parts.push({ text: message.content });
  }
  for (const call of message.tool_calls || []) {
    let args: unknown = {};
    try { args = JSON.parse(call.function.arguments || "{}"); } catch { args = {}; }
    parts.push({ functionCall: { name: call.function.name, args } });
  }
  if (!parts.length) parts.push({ text: "" });
  return parts;
}

export function geminiChatBody(request: ChatRequest): { body: Record<string, unknown>; warnings: string[] } {
  const warnings: string[] = [];
  for (const [value, name] of [[request.presencePenalty, "presence_penalty"], [request.frequencyPenalty, "frequency_penalty"], [request.logitBias, "logit_bias"], [request.logprobs, "logprobs"], [request.user, "user"], [request.parallelToolCalls, "parallel_tool_calls"]] as const) {
    if (value !== undefined) warnings.push(name);
  }
  const systemParts: string[] = [];
  const contents: { role: "user" | "model"; parts: Part[] }[] = [];
  for (const message of request.messages) {
    if (message.role === "system" || message.role === "developer") {
      const text = contentToText(message.content);
      if (text) systemParts.push(text);
    } else if (message.role === "tool" || message.role === "function") {
      let response: unknown = contentToText(message.content);
      try { response = JSON.parse(response as string); } catch { /* Keep text. */ }
      contents.push({ role: "user", parts: [{ functionResponse: { name: message.name || message.tool_call_id || "tool", response: typeof response === "object" && response !== null ? response : { result: response } } }] });
    } else {
      contents.push({ role: message.role === "assistant" ? "model" : "user", parts: contentParts(message) });
    }
  }
  if (!contents.length) throw new ProviderError("Gemini requires at least one user or assistant message.", { status: 400, code: "invalid_request", provider: "gemini" });
  const generationConfig: Record<string, unknown> = {
    ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    ...(request.topP !== undefined ? { topP: request.topP } : {}),
    ...(request.maxTokens !== undefined ? { maxOutputTokens: request.maxTokens } : {}),
    ...(request.stop !== undefined ? { stopSequences: Array.isArray(request.stop) ? request.stop : [request.stop] } : {}),
    ...(request.seed !== undefined ? { seed: request.seed } : {}),
    ...(request.n !== undefined && request.n > 1 ? { candidateCount: request.n } : {}),
  };
  if (request.responseFormat?.type === "json_object") generationConfig.responseMimeType = "application/json";
  if (request.responseFormat?.type === "json_schema") {
    generationConfig.responseMimeType = "application/json";
    if (request.responseFormat.json_schema.schema) generationConfig.responseSchema = sanitizeGeminiSchema(request.responseFormat.json_schema.schema);
  }
  const toolConfig = request.toolChoice === undefined ? undefined : {
    functionCallingConfig: request.toolChoice === "auto" ? { mode: "AUTO" }
      : request.toolChoice === "none" ? { mode: "NONE" }
      : request.toolChoice === "required" ? { mode: "ANY" }
      : { mode: "ANY", allowedFunctionNames: [request.toolChoice.function.name] },
  };
  return {
    warnings,
    body: {
      contents,
      ...(systemParts.length ? { systemInstruction: { parts: [{ text: systemParts.join("\n\n") }] } } : {}),
      ...(Object.keys(generationConfig).length ? { generationConfig } : {}),
      ...(request.tools?.length ? {
        tools: [{ functionDeclarations: request.tools.map((tool) => ({
          name: tool.function.name,
          description: tool.function.description || "",
          parameters: sanitizeGeminiSchema(tool.function.parameters || { type: "object", properties: {} }),
        })) }],
      } : {}),
      ...(toolConfig ? { toolConfig } : {}),
    },
  };
}

const FINISH_REASONS: Record<string, string> = { STOP: "stop", MAX_TOKENS: "length", SAFETY: "content_filter", RECITATION: "content_filter", BLOCKLIST: "content_filter", PROHIBITED_CONTENT: "content_filter" };

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string; functionCall?: { name: string; args?: unknown }; inlineData?: { mimeType?: string; data?: string } }[] }; finishReason?: string; index?: number }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
  modelVersion?: string;
  promptFeedback?: { blockReason?: string };
};

function normalizeGemini(result: GeminiResponse, request: ChatRequest, ctx: AdapterContext, warnings: string[]): NormalizedChat {
  if (!result.candidates?.length) {
    const blocked = result.promptFeedback?.blockReason;
    throw new ProviderError(blocked ? `Gemini blocked the prompt (${blocked}).` : "The provider response did not contain any candidates.", { status: blocked ? 400 : 502, code: blocked ? "content_filtered" : "provider_error", provider: "gemini", model: request.model });
  }
  const choices = result.candidates.map((candidate, position) => {
    const parts = candidate.content?.parts || [];
    const text = parts.filter((part) => typeof part.text === "string").map((part) => part.text).join("");
    const toolCalls: ToolCall[] = parts.filter((part) => part.functionCall).map((part, index) => ({
      id: `call_${position}_${index}`,
      type: "function",
      function: { name: part.functionCall!.name, arguments: JSON.stringify(part.functionCall!.args ?? {}) },
    }));
    return {
      index: candidate.index ?? position,
      message: { role: "assistant" as const, content: text || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) },
      finishReason: toolCalls.length ? "tool_calls" : FINISH_REASONS[candidate.finishReason || ""] || "stop",
    };
  });
  const promptTokens = Number(result.usageMetadata?.promptTokenCount || 0);
  const completionTokens = Number(result.usageMetadata?.candidatesTokenCount || 0);
  return {
    id: ctx.requestId,
    model: result.modelVersion || request.model,
    choices,
    usage: { promptTokens, completionTokens, totalTokens: Number(result.usageMetadata?.totalTokenCount || promptTokens + completionTokens), raw: result.usageMetadata as Record<string, unknown> | undefined },
    raw: result,
    warnings,
  };
}

function float32Base64(values: number[]): string {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => buffer.writeFloatLE(value, index * 4));
  return buffer.toString("base64");
}

const SIZE_TO_ASPECT: Record<string, string> = {
  "1024x1024": "1:1", "1792x1024": "16:9", "1024x1792": "9:16", "1536x1024": "3:2", "1024x1536": "2:3", "512x512": "1:1", "256x256": "1:1",
};

export const geminiAdapter: ProviderAdapter = {
  type: "gemini",

  async chat(config, request, ctx) {
    const { body, warnings } = geminiChatBody(request);
    const result = await fetchJson<GeminiResponse>(config, modelPath(config, request.model, "generateContent"), {
      method: "POST", headers: headers(config, ctx), body,
    }, ctx, request.model);
    return normalizeGemini(result, request, ctx, warnings);
  },

  async chatStream(config, request, ctx) {
    const { body } = geminiChatBody(request);
    const url = modelPath(config, request.model, "streamGenerateContent");
    url.searchParams.set("alt", "sse");
    const events = await fetchEventStream(config, url, { headers: headers(config, ctx), body }, ctx, request.model);
    return (async function* (): AsyncIterable<StreamChunk> {
      let started = false;
      let toolIndex = 0;
      for await (const { data } of events) {
        let parsed: GeminiResponse;
        try { parsed = JSON.parse(data); } catch { continue; }
        const candidate = parsed.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        const text = parts.filter((part) => typeof part.text === "string").map((part) => part.text).join("");
        const toolCalls = parts.filter((part) => part.functionCall).map((part) => ({
          index: toolIndex++,
          id: `call_${toolIndex}`,
          type: "function",
          function: { name: part.functionCall!.name, arguments: JSON.stringify(part.functionCall!.args ?? {}) },
        }));
        const promptTokens = Number(parsed.usageMetadata?.promptTokenCount || 0);
        const completionTokens = Number(parsed.usageMetadata?.candidatesTokenCount || 0);
        yield {
          id: ctx.requestId,
          model: parsed.modelVersion || request.model,
          choices: [{
            index: 0,
            delta: { ...(!started ? { role: "assistant" } : {}), ...(text ? { content: text } : {}), ...(toolCalls.length ? { tool_calls: toolCalls } : {}) },
            finishReason: candidate?.finishReason ? (toolCalls.length ? "tool_calls" : FINISH_REASONS[candidate.finishReason] || "stop") : null,
          }],
          ...(parsed.usageMetadata ? { usage: { promptTokens, completionTokens, totalTokens: Number(parsed.usageMetadata.totalTokenCount || promptTokens + completionTokens) } } : {}),
        };
        started = true;
      }
    })();
  },

  async embeddings(config, request: EmbeddingsRequest, ctx) {
    const inputs = Array.isArray(request.input) ? request.input : [request.input];
    if (inputs.some((input) => typeof input !== "string")) {
      throw new ProviderError("Gemini embeddings accept text input only, not token arrays.", { status: 400, code: "unsupported_capability", provider: "gemini", model: request.model });
    }
    const texts = inputs as string[];
    const embedRequest = (text: string) => ({
      model: `models/${request.model.replace(/^models\//, "")}`,
      content: { parts: [{ text }] },
      ...(request.dimensions ? { outputDimensionality: request.dimensions } : {}),
    });
    let values: number[][];
    let raw: unknown;
    if (texts.length === 1) {
      const result = await fetchJson<{ embedding?: { values?: number[] } }>(config, modelPath(config, request.model, "embedContent"), {
        method: "POST", headers: headers(config, ctx), body: embedRequest(texts[0]),
      }, ctx, request.model);
      raw = result;
      values = [result.embedding?.values || []];
    } else {
      const result = await fetchJson<{ embeddings?: { values?: number[] }[] }>(config, modelPath(config, request.model, "batchEmbedContents"), {
        method: "POST", headers: headers(config, ctx), body: { requests: texts.map(embedRequest) },
      }, ctx, request.model);
      raw = result;
      values = (result.embeddings || []).map((embedding) => embedding.values || []);
    }
    const promptTokens = texts.reduce((sum, text) => sum + Math.ceil(text.length / 4), 0);
    return {
      model: request.model,
      data: values.map((embedding, index) => ({ index, embedding: request.encodingFormat === "base64" ? float32Base64(embedding) : embedding })),
      usage: { promptTokens, completionTokens: 0, totalTokens: promptTokens },
      raw,
      warnings: request.user ? ["user"] : [],
    };
  },

  async images(config, request: ImagesRequest, ctx) {
    if (request.responseFormat === "url") {
      throw new ProviderError("Gemini image generation returns base64 data only; request response_format \"b64_json\".", { status: 400, code: "unsupported_capability", provider: "gemini", model: request.model });
    }
    const warnings = ["quality", "style", "background", "output_format"].filter((name) => (request as unknown as Record<string, unknown>)[name === "output_format" ? "outputFormat" : name] !== undefined);
    if (/imagen/i.test(request.model)) {
      const result = await fetchJson<{ predictions?: { bytesBase64Encoded?: string; mimeType?: string }[] }>(
        config, modelPath(config, request.model, "predict"),
        { method: "POST", headers: headers(config, ctx), body: { instances: [{ prompt: request.prompt }], parameters: { sampleCount: Math.min(4, Math.max(1, request.n || 1)), ...(request.size && SIZE_TO_ASPECT[request.size] ? { aspectRatio: SIZE_TO_ASPECT[request.size] } : {}) } } },
        ctx, request.model,
      );
      return { created: Math.floor(Date.now() / 1000), data: (result.predictions || []).map((prediction) => ({ b64_json: prediction.bytesBase64Encoded })), raw: result, warnings };
    }
    // Gemini image-capable chat models return inline image parts.
    const result = await fetchJson<GeminiResponse>(config, modelPath(config, request.model, "generateContent"), {
      method: "POST", headers: headers(config, ctx),
      body: { contents: [{ role: "user", parts: [{ text: request.prompt }] }], generationConfig: { responseModalities: ["IMAGE"] } },
    }, ctx, request.model);
    const data = (result.candidates || []).flatMap((candidate) => (candidate.content?.parts || [])
      .filter((part) => part.inlineData?.data)
      .map((part) => ({ b64_json: part.inlineData!.data })));
    if (!data.length) throw new ProviderError("Gemini did not return an image for this model/prompt.", { status: 502, code: "provider_error", provider: "gemini", model: request.model });
    return { created: Math.floor(Date.now() / 1000), data, raw: result, warnings };
  },

  async listModels(config, ctx) {
    const url = joinUrl(base(config), `${apiVersion(config)}/models?pageSize=1000`);
    const body = await fetchJson<{ models?: { name: string; displayName?: string; inputTokenLimit?: number; outputTokenLimit?: number; supportedGenerationMethods?: string[] }[] }>(
      config, url, { method: "GET", headers: headers(config, ctx) }, ctx, "",
    );
    return (body.models || []).filter((model) => model.name).map((model): DiscoveredModel => {
      const id = model.name.replace(/^models\//, "");
      const methods = model.supportedGenerationMethods || [];
      const embedding = methods.includes("embedContent");
      const chat = methods.includes("generateContent");
      const inferred = inferCapabilities(id, "gemini");
      return {
        id,
        displayName: model.displayName,
        tasks: embedding && !chat ? ["embedding"] : inferTasks(id, "gemini"),
        capabilities: { ...inferred, chat, embedding, streaming: chat && methods.includes("streamGenerateContent") },
        contextWindow: model.inputTokenLimit,
        maxOutputTokens: model.outputTokenLimit,
        ownedBy: "google",
      };
    });
  },
};
