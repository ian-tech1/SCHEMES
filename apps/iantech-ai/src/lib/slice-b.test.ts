/* eslint-disable @typescript-eslint/no-explicit-any -- mock upstream payloads in tests */
import { describe, expect, it, vi } from "vitest";
import { anthropicAdapter, anthropicChatBody } from "@/lib/providers/anthropic";
import { geminiAdapter, geminiChatBody, sanitizeGeminiSchema } from "@/lib/providers/gemini";
import { openAiCompatibleAdapter, openAiChatBody } from "@/lib/providers/openai-compatible";
import {
  backoffDelayMs, circuitOnFailure, circuitOnSuccess, estimateModelCost,
  inferCapabilities, selectCandidates,
} from "@/lib/providers/routing";
import { PROVIDER_PRESETS, DEFAULT_BASE_URLS } from "@/lib/providers/presets";
import type { ProviderConfig } from "@/lib/providers/types";
import { completeChatWithProviders, callProviderJsonWithProviders, testProviderConnection } from "@/lib/provider";
import { validateProviderInput, validateProviderConfig, transientProviderConfig } from "@/lib/provider-settings";
import {
  chatCompletionsSchema, normalizeChatRequest, openAiErrorBody, responsesSchema,
  responsesToChatBody, chatToResponsesObject, conversationIdToResponseId, responseIdToConversationId,
} from "@/lib/openai-compat";

/* Mock upstream helpers — no network, no real keys, no spend. */

function makeProvider(overrides: Partial<ProviderConfig> = {}): ProviderConfig {
  return {
    id: 1,
    type: "openai-compatible",
    provider: "openai-compatible",
    label: "Mock",
    baseUrl: "https://api.openai.com/v1",
    apiKey: "mock-upstream-key-123456",
    models: ["mock-chat"],
    defaultModel: "mock-chat",
    failoverPriority: 100,
    enabled: true,
    config: {},
    modelMeta: [],
    health: { status: "unknown", consecutiveFailures: 0, cooldownUntil: null, lastCheckedAt: null, lastError: "", lastLatencyMs: null, totalRequests: 0, totalErrors: 0, totalLatencyMs: 0 },
    ...overrides,
  };
}

function jsonFetch(handler: (url: string, init: RequestInit) => { status?: number; body: unknown; headers?: Record<string, string> }) {
  const calls: { url: string; init: RequestInit; body: any }[] = [];
  const fetchImpl = (async (input: any, init: RequestInit = {}) => {
    const url = String(input);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, init, body });
    const result = handler(url, init);
    return new Response(JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: { "content-type": "application/json", ...(result.headers || {}) },
    });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function sseFetch(events: string) {
  const calls: { url: string; body: any }[] = [];
  const fetchImpl = (async (input: any, init: RequestInit = {}) => {
    calls.push({ url: String(input), body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(events, { status: 200, headers: { "content-type": "text/event-stream" } });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const ctx = (fetchImpl: typeof fetch) => ({ requestId: "test-request", fetchImpl });

describe("openai-compatible adapter", () => {
  it("passes standard params and tools through, normalizes the reply", async () => {
    const { fetchImpl, calls } = jsonFetch(() => ({
      body: {
        id: "chatcmpl-1", model: "mock-chat",
        choices: [{ index: 0, message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "get_weather", arguments: "{\"city\":\"Nairobi\"}" } }] }, finish_reason: "tool_calls" }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      },
    }));
    const result = await openAiCompatibleAdapter.chat(makeProvider(), {
      model: "mock-chat",
      messages: [{ role: "user", content: [{ type: "text", text: "Weather?" }, { type: "image_url", image_url: { url: "https://example.com/a.png" } }] }],
      temperature: 0.2, topP: 0.9, maxTokens: 100, stop: ["END"], seed: 7, n: 1, user: "u1",
      responseFormat: { type: "json_schema", json_schema: { name: "r", schema: { type: "object" } } },
      tools: [{ type: "function", function: { name: "get_weather", parameters: { type: "object" } } }],
      toolChoice: "auto",
    }, ctx(fetchImpl));
    expect(calls[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(calls[0].body).toMatchObject({ top_p: 0.9, stop: ["END"], seed: 7, user: "u1", tool_choice: "auto" });
    expect(calls[0].body.response_format.type).toBe("json_schema");
    expect(result.choices[0].message.tool_calls?.[0].function.name).toBe("get_weather");
    expect(result.usage).toMatchObject({ promptTokens: 10, completionTokens: 5 });
    expect(openAiChatBody({ model: "m", messages: [], maxTokens: 5 }, true)).toMatchObject({ stream: true, stream_options: { include_usage: true } });
  });

  it("parses streaming chunks including usage", async () => {
    const { fetchImpl } = sseFetch([
      'data: {"id":"c1","model":"mock-chat","choices":[{"index":0,"delta":{"role":"assistant","content":"Hel"},"finish_reason":null}]}',
      'data: {"id":"c1","model":"mock-chat","choices":[{"index":0,"delta":{"content":"lo"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}',
      "data: [DONE]",
      "",
    ].join("\n\n"));
    const chunks = [];
    for await (const chunk of await openAiCompatibleAdapter.chatStream(makeProvider(), { model: "mock-chat", messages: [{ role: "user", content: "hi" }] }, ctx(fetchImpl))) chunks.push(chunk);
    expect(chunks.map((chunk) => chunk.choices[0]?.delta.content || "").join("")).toBe("Hello");
    expect(chunks.at(-1)?.usage?.totalTokens).toBe(5);
  });

  it("lists models for discovery", async () => {
    const { fetchImpl, calls } = jsonFetch(() => ({ body: { data: [{ id: "gpt-4o-mini", owned_by: "openai" }] } }));
    const models = await openAiCompatibleAdapter.listModels(makeProvider(), ctx(fetchImpl));
    expect(calls[0].url).toBe("https://api.openai.com/v1/models");
    expect(models[0]).toMatchObject({ id: "gpt-4o-mini", ownedBy: "openai" });
  });
});

describe("anthropic adapter", () => {
  const provider = makeProvider({ type: "anthropic", provider: "anthropic", baseUrl: "https://api.anthropic.com", models: ["claude-test"], defaultModel: "claude-test" });

  it("translates system, images, tools and tool results", () => {
    const { body, warnings } = anthropicChatBody({
      model: "claude-test",
      messages: [
        { role: "system", content: "Be brief." },
        { role: "user", content: [{ type: "text", text: "Look" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }] },
        { role: "assistant", content: null, tool_calls: [{ id: "toolu_1", type: "function", function: { name: "lookup", arguments: "{\"q\":1}" } }] },
        { role: "tool", content: "result", tool_call_id: "toolu_1" },
      ],
      maxTokens: 500, temperature: 1.8, stop: "END", seed: 3,
      tools: [{ type: "function", function: { name: "lookup", description: "Look up", parameters: { type: "object", properties: {} } } }],
      toolChoice: { type: "function", function: { name: "lookup" } },
    }, false);
    expect(body.system).toBe("Be brief.");
    expect(body.temperature).toBe(1); // clamped to Anthropic's range
    expect(body.stop_sequences).toEqual(["END"]);
    expect(warnings).toContain("seed");
    const messages = body.messages as any[];
    expect(messages[0].content[1]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/png" } });
    expect(messages[1].content[0]).toMatchObject({ type: "tool_use", id: "toolu_1", input: { q: 1 } });
    expect(messages[2].content[0]).toMatchObject({ type: "tool_result", tool_use_id: "toolu_1" });
    expect(body.tools).toEqual([{ name: "lookup", description: "Look up", input_schema: { type: "object", properties: {} } }]);
    expect(body.tool_choice).toEqual({ type: "tool", name: "lookup" });
  });

  it("normalizes message responses and usage", async () => {
    const { fetchImpl, calls } = jsonFetch(() => ({
      body: { id: "msg_1", model: "claude-test", stop_reason: "end_turn", content: [{ type: "text", text: "Jambo" }], usage: { input_tokens: 12, output_tokens: 4 } },
    }));
    const result = await anthropicAdapter.chat(provider, { model: "claude-test", messages: [{ role: "user", content: "hi" }] }, ctx(fetchImpl));
    expect(calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect((calls[0].init.headers as any)["anthropic-version"]).toBe("2023-06-01");
    expect(result.choices[0].message.content).toBe("Jambo");
    expect(result.usage.totalTokens).toBe(16);
  });

  it("translates streaming events to normalized chunks", async () => {
    const { fetchImpl } = sseFetch([
      'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","model":"claude-test","usage":{"input_tokens":9}}}',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Habari"}}',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}',
      'event: message_stop\ndata: {"type":"message_stop"}',
      "",
    ].join("\n\n"));
    const chunks = [];
    for await (const chunk of await anthropicAdapter.chatStream(provider, { model: "claude-test", messages: [{ role: "user", content: "hi" }] }, ctx(fetchImpl))) chunks.push(chunk);
    expect(chunks.map((chunk) => chunk.choices[0]?.delta.content || "").join("")).toBe("Habari");
    expect(chunks.at(-1)?.usage).toMatchObject({ promptTokens: 9, completionTokens: 3 });
    expect(chunks.at(-1)?.choices[0].finishReason).toBe("stop");
  });

  it("honestly rejects embeddings/images and n>1", async () => {
    await expect(anthropicAdapter.embeddings(provider, { model: "claude-test", input: "x" }, ctx(fetch))).rejects.toMatchObject({ status: 400, code: "unsupported_capability" });
    await expect(anthropicAdapter.images(provider, { model: "claude-test", prompt: "x" }, ctx(fetch))).rejects.toMatchObject({ code: "unsupported_capability" });
    expect(() => anthropicChatBody({ model: "claude-test", messages: [{ role: "user", content: "x" }], n: 2 }, false)).toThrow(/n > 1/);
  });
});

describe("gemini adapter", () => {
  const provider = makeProvider({ type: "gemini", provider: "gemini", baseUrl: "https://generativelanguage.googleapis.com", models: ["gemini-test"], defaultModel: "gemini-test" });

  it("translates system instruction, tools and JSON schema", () => {
    const { body } = geminiChatBody({
      model: "gemini-test",
      messages: [
        { role: "system", content: "Be brief." },
        { role: "user", content: "hi" },
        { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "lookup", arguments: "{\"q\":\"x\"}" } }] },
        { role: "tool", content: "{\"found\":true}", name: "lookup", tool_call_id: "call_1" },
      ],
      maxTokens: 256, seed: 5, n: 2,
      responseFormat: { type: "json_schema", json_schema: { name: "r", schema: { type: "object", additionalProperties: false, properties: { a: { type: "string" } } } } },
      tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object", additionalProperties: false } } }],
      toolChoice: "required",
    });
    expect((body.systemInstruction as any).parts[0].text).toBe("Be brief.");
    const contents = body.contents as any[];
    expect(contents[1].role).toBe("model");
    expect(contents[1].parts[0].functionCall).toMatchObject({ name: "lookup", args: { q: "x" } });
    expect(contents[2].parts[0].functionResponse).toMatchObject({ name: "lookup", response: { found: true } });
    const config = body.generationConfig as any;
    expect(config).toMatchObject({ maxOutputTokens: 256, seed: 5, candidateCount: 2, responseMimeType: "application/json" });
    expect(config.responseSchema.additionalProperties).toBeUndefined();
    expect((body.tools as any)[0].functionDeclarations[0].parameters.additionalProperties).toBeUndefined();
    expect((body.toolConfig as any).functionCallingConfig.mode).toBe("ANY");
    expect(sanitizeGeminiSchema({ type: "object", properties: { n: { type: "integer" } } })).toMatchObject({ type: "OBJECT" });
  });

  it("normalizes generateContent and streams", async () => {
    const { fetchImpl, calls } = jsonFetch(() => ({
      body: { candidates: [{ content: { parts: [{ text: "Sawa" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2, totalTokenCount: 9 }, modelVersion: "gemini-test" },
    }));
    const result = await geminiAdapter.chat(provider, { model: "gemini-test", messages: [{ role: "user", content: "hi" }] }, ctx(fetchImpl));
    expect(calls[0].url).toContain("/v1beta/models/gemini-test:generateContent");
    expect(result.choices[0].message.content).toBe("Sawa");
    expect(result.usage.totalTokens).toBe(9);

    const stream = sseFetch('data: {"candidates":[{"content":{"parts":[{"text":"Ha"}]}}],"usageMetadata":{"promptTokenCount":7,"candidatesTokenCount":1}}\n\ndata: {"candidates":[{"content":{"parts":[{"text":"bari"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":7,"candidatesTokenCount":2,"totalTokenCount":9}}\n\n');
    const chunks = [];
    for await (const chunk of await geminiAdapter.chatStream(provider, { model: "gemini-test", messages: [{ role: "user", content: "hi" }] }, ctx(stream.fetchImpl))) chunks.push(chunk);
    expect(chunks.map((chunk) => chunk.choices[0]?.delta.content || "").join("")).toBe("Habari");
    expect(stream.calls[0].url).toContain("streamGenerateContent?alt=sse");
  });

  it("supports batch embeddings with base64 and Imagen images", async () => {
    const embed = jsonFetch(() => ({ body: { embeddings: [{ values: [0.1, 0.2] }, { values: [0.3, 0.4] }] } }));
    const embeddings = await geminiAdapter.embeddings(provider, { model: "gemini-embedding-001", input: ["a", "b"], encodingFormat: "base64", dimensions: 2 }, ctx(embed.fetchImpl));
    expect(embed.calls[0].url).toContain(":batchEmbedContents");
    expect(typeof embeddings.data[0].embedding).toBe("string");
    expect(Buffer.from(embeddings.data[0].embedding as string, "base64").length).toBe(8);

    const image = jsonFetch(() => ({ body: { predictions: [{ bytesBase64Encoded: "aW1hZ2U=" }] } }));
    const images = await geminiAdapter.images(provider, { model: "imagen-4", prompt: "poster", size: "1792x1024", n: 1 }, ctx(image.fetchImpl));
    expect(image.calls[0].body.parameters).toMatchObject({ sampleCount: 1, aspectRatio: "16:9" });
    expect(images.data[0].b64_json).toBe("aW1hZ2U=");
    await expect(geminiAdapter.images(provider, { model: "imagen-4", prompt: "x", responseFormat: "url" }, ctx(fetch))).rejects.toMatchObject({ code: "unsupported_capability" });
  });

  it("discovers models with capabilities from supported methods", async () => {
    const { fetchImpl } = jsonFetch(() => ({
      body: { models: [
        { name: "models/gemini-test", displayName: "Gemini Test", inputTokenLimit: 1000, supportedGenerationMethods: ["generateContent", "streamGenerateContent"] },
        { name: "models/gemini-embedding-001", supportedGenerationMethods: ["embedContent"] },
      ] },
    }));
    const models = await geminiAdapter.listModels(provider, ctx(fetchImpl));
    expect(models[0]).toMatchObject({ id: "gemini-test", contextWindow: 1000 });
    expect(models[1].tasks).toEqual(["embedding"]);
  });
});

describe("routing", () => {
  const cheap = makeProvider({
    id: 2, label: "Cheap", failoverPriority: 200, models: ["cheap-chat"], defaultModel: "cheap-chat",
    modelMeta: [{ model: "cheap-chat", tasks: ["chat", "document"], capabilities: inferCapabilities("cheap-chat", "openai-compatible"), pricing: { inputPerMillion: 0.1, outputPerMillion: 0.2 }, priority: 100, isDefault: true, enabled: true, source: "manual" }],
  });
  const pricey = makeProvider({
    id: 3, label: "Pricey", failoverPriority: 10, models: ["pricey-chat"], defaultModel: "pricey-chat",
    modelMeta: [{ model: "pricey-chat", tasks: ["chat"], capabilities: inferCapabilities("pricey-chat", "openai-compatible"), pricing: { inputPerMillion: 10, outputPerMillion: 30 }, priority: 100, isDefault: true, enabled: true, source: "manual" }],
  });

  it("priority strategy prefers failover priority; cost strategy prefers cheaper", () => {
    expect(selectCandidates([cheap, pricey], { task: "chat" })[0].provider.label).toBe("Pricey");
    expect(selectCandidates([cheap, pricey], { task: "chat", strategy: "cost", estimatedPromptTokens: 100_000, estimatedCompletionTokens: 50_000 })[0].provider.label).toBe("Cheap");
  });

  it("filters by task and skips cooled-down providers", () => {
    const embedder = makeProvider({ id: 4, models: ["text-embedding-3-small"], defaultModel: "text-embedding-3-small" });
    expect(selectCandidates([cheap, embedder], { task: "embedding" }).map((c) => c.model)).toEqual(["text-embedding-3-small"]);
    expect(selectCandidates([cheap, embedder], { task: "document" }).map((c) => c.model)).toContain("cheap-chat");
    const cooled = { ...pricey, health: { ...pricey.health, cooldownUntil: new Date(Date.now() + 60_000).toISOString() } };
    expect(selectCandidates([cheap, cooled], { task: "chat" })[0].provider.label).toBe("Cheap");
    // When everything is cooled down, candidates are still returned (earliest first).
    const cooledCheap = { ...cheap, health: { ...cheap.health, cooldownUntil: new Date(Date.now() + 30_000).toISOString() } };
    expect(selectCandidates([cooledCheap, cooled], { task: "chat" })[0].provider.label).toBe("Cheap");
  });

  it("circuit breaker trips on repeated and auth failures, resets on success", () => {
    let state = { consecutiveFailures: 4, cooldownUntil: null as string | null };
    const tripped = circuitOnFailure(state, 1_000_000, 500);
    expect(tripped.tripped).toBe(true);
    expect(new Date(tripped.cooldownUntil!).getTime()).toBe(1_000_000 + 30_000);
    expect(circuitOnFailure({ consecutiveFailures: 0, cooldownUntil: null }, 0, 401).tripped).toBe(true);
    expect(circuitOnFailure({ consecutiveFailures: 0, cooldownUntil: null }, 0, 500).tripped).toBe(false);
    expect(circuitOnSuccess()).toEqual({ consecutiveFailures: 0, cooldownUntil: null });
    state = tripped;
    expect(state.consecutiveFailures).toBe(5);
  });

  it("backoff honours retry-after and caps growth; cost estimate uses pricing", () => {
    expect(backoffDelayMs(0, 2_000)).toBe(2_000);
    expect(backoffDelayMs(10, undefined, () => 1)).toBeLessThanOrEqual(8_000);
    expect(estimateModelCost(cheap.modelMeta[0], { promptTokens: 1_000_000, completionTokens: 1_000_000, task: "chat" })).toBeCloseTo(0.3);
    expect(estimateModelCost({ ...cheap.modelMeta[0], pricing: {} }, { promptTokens: 10, task: "chat" })).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("engine retry and fallback", () => {
  it("retries a 429 on the same provider, then succeeds", async () => {
    let attempts = 0;
    const { fetchImpl } = jsonFetch(() => {
      attempts++;
      return attempts === 1
        ? { status: 429, body: { error: { message: "slow down" } }, headers: { "retry-after": "0" } }
        : { body: { id: "c", model: "mock-chat", choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } } };
    });
    const sleep = vi.fn(async () => undefined);
    const output = await completeChatWithProviders([makeProvider()], {
      messages: [{ role: "user", content: "hi" }], fetchImpl, sleep, recordStats: false,
    });
    expect("result" in output && output.result.content).toBe("ok");
    expect(attempts).toBe(2);
    expect(sleep).toHaveBeenCalled();
  });

  it("falls back to the next provider after exhausting retries", async () => {
    const failing = makeProvider({ id: 1, label: "Failing", baseUrl: "https://fail.example.com/v1", failoverPriority: 10 });
    const working = makeProvider({ id: 2, label: "Working", baseUrl: "https://ok.example.com/v1", failoverPriority: 20 });
    const { fetchImpl } = jsonFetch((url) => url.includes("fail.example.com")
      ? { status: 503, body: { error: { message: "down" } } }
      : { body: { id: "c", model: "mock-chat", choices: [{ message: { content: "from backup" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 2 } } });
    const output = await completeChatWithProviders([failing, working], {
      messages: [{ role: "user", content: "hi" }], fetchImpl, sleep: async () => undefined, recordStats: false, maxRetriesPerProvider: 1,
    });
    expect("result" in output && output.result.content).toBe("from backup");
    expect("result" in output && output.providerId).toBe(2);
  });

  it("does not fall back on invalid-request errors and reports model_not_found", async () => {
    const { fetchImpl } = jsonFetch(() => ({ status: 400, body: { error: { message: "bad param" } } }));
    await expect(completeChatWithProviders([makeProvider()], {
      messages: [{ role: "user", content: "hi" }], fetchImpl, recordStats: false,
    })).rejects.toMatchObject({ status: 400 });
    await expect(completeChatWithProviders([makeProvider()], {
      messages: [{ role: "user", content: "hi" }], model: "nope", fetchImpl, recordStats: false,
    })).rejects.toMatchObject({ status: 400, code: "model_not_found" });
  });

  it("streams normalized SSE through the engine and routes embeddings by task", async () => {
    const stream = sseFetch('data: {"id":"c1","model":"mock-chat","choices":[{"index":0,"delta":{"content":"Hi"},"finish_reason":null}]}\n\ndata: {"id":"c1","model":"mock-chat","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":2,"completion_tokens":1,"total_tokens":3}}\n\ndata: [DONE]\n\n');
    const output = await completeChatWithProviders([makeProvider()], {
      messages: [{ role: "user", content: "hi" }], stream: true, fetchImpl: stream.fetchImpl, recordStats: false,
    });
    expect("response" in output).toBe(true);
    if ("response" in output) {
      const text = await output.response.text();
      expect(text).toContain('"content":"Hi"');
      expect(text).toContain("[DONE]");
    }

    const embedder = makeProvider({ id: 5, models: ["text-embedding-3-small"], defaultModel: "text-embedding-3-small" });
    const embed = jsonFetch(() => ({ body: { model: "text-embedding-3-small", data: [{ index: 0, embedding: [0.1] }], usage: { prompt_tokens: 4, total_tokens: 4 } } }));
    const result = await callProviderJsonWithProviders([makeProvider(), embedder], {
      endpoint: "embeddings", body: { input: "hello" }, fetchImpl: embed.fetchImpl, recordStats: false,
    });
    expect(result.providerId).toBe(5);
    expect((result.body as any).data[0].embedding).toEqual([0.1]);
  });

  it("test-connection reports honest failure", async () => {
    const { fetchImpl } = jsonFetch(() => ({ status: 401, body: { error: { message: "invalid api key" } } }));
    const result = await testProviderConnection(makeProvider(), { fetchImpl, record: false });
    expect(result.ok).toBe(false);
    expect(result.error).toMatchObject({ status: 401 });
    const ok = jsonFetch(() => ({ body: { data: [{ id: "a" }, { id: "b" }] } }));
    const success = await testProviderConnection(makeProvider(), { fetchImpl: ok.fetchImpl, record: false });
    expect(success).toMatchObject({ ok: true, modelsFound: 2 });
  });
});

describe("provider settings validation", () => {
  it("accepts all three provider types with preset defaults", () => {
    for (const preset of PROVIDER_PRESETS) {
      if (preset.id === "custom") continue;
      const validated = validateProviderInput({
        provider: preset.type, label: preset.label, baseUrl: preset.baseUrl,
        apiKey: "upstream-key-123456", models: preset.exampleModels, defaultModel: preset.exampleModels[0],
      }, { requireApiKey: true });
      expect(validated.type).toBe(preset.type);
    }
    expect(DEFAULT_BASE_URLS.anthropic).toContain("anthropic.com");
    expect(DEFAULT_BASE_URLS.gemini).toContain("googleapis.com");
  });

  it("rejects platform keys, unknown types and auth extra headers", () => {
    expect(() => validateProviderInput({ provider: "openai-compatible", label: "X", apiKey: "ITAI_secretsecret", models: ["m"], defaultModel: "m" })).toThrow(/platform API key/);
    expect(() => validateProviderInput({ provider: "cohere", label: "X", apiKey: "upstream-key-123456", models: ["m"], defaultModel: "m" })).toThrow(/Provider type/);
    expect(() => validateProviderConfig({ extraHeaders: { Authorization: "Bearer x" } })).toThrow(/not allowed/);
    expect(validateProviderConfig({ extraHeaders: { "X-Title": "Ian Tech" } })).toEqual({ extraHeaders: { "x-title": "Ian Tech" } });
    const transient = transientProviderConfig({ provider: "gemini", label: "Gemini", apiKey: "upstream-key-123456", models: ["gemini-test"], defaultModel: "gemini-test" });
    expect(transient.baseUrl).toBe(DEFAULT_BASE_URLS.gemini);
  });
});

describe("openai compatibility layer", () => {
  it("accepts standard params and unknown fields instead of rejecting them", () => {
    const body = chatCompletionsSchema.parse({
      model: "mock-chat",
      messages: [{ role: "developer", content: "sys" }, { role: "user", content: [{ type: "text", text: "hi" }, { type: "image_url", image_url: { url: "https://example.com/a.png", detail: "low" } }] }],
      temperature: 0.5, top_p: 0.9, max_completion_tokens: 500, stop: ["END"], seed: 42, n: 2,
      user: "teacher-1", presence_penalty: 0.1, frequency_penalty: 0.2,
      response_format: { type: "json_schema", json_schema: { name: "r", schema: { type: "object" }, strict: true } },
      tools: [{ type: "function", function: { name: "f", parameters: { type: "object" } } }],
      tool_choice: "auto", parallel_tool_calls: true, stream: false,
      some_future_param: { nested: true },
    });
    const { input, ignoredParams } = normalizeChatRequest(body);
    expect(input).toMatchObject({ topP: 0.9, maxTokens: 500, seed: 42, n: 2, user: "teacher-1" });
    expect(input.responseFormat?.type).toBe("json_schema");
    expect(ignoredParams).toContain("some_future_param");
    expect(() => normalizeChatRequest(chatCompletionsSchema.parse({
      messages: [{ role: "user", content: "hi" }], response_format: { type: "json_schema" },
    }))).toThrow(/json_schema is required/);
  });

  it("error envelope maps types like OpenAI", () => {
    expect(openAiErrorBody("bad", 400, "invalid_request").error.type).toBe("invalid_request_error");
    expect(openAiErrorBody("no", 401).error.type).toBe("authentication_error");
    expect(openAiErrorBody("slow", 429).error.type).toBe("rate_limit_error");
    expect(openAiErrorBody("down", 503).error.type).toBe("server_error");
    expect(openAiErrorBody("gone", 404, "model_not_found").error).toMatchObject({ code: "model_not_found", param: null });
  });

  it("translates Responses requests and replies, including continuation IDs", () => {
    const conversationId = "123e4567-e89b-12d3-a456-426614174000";
    const responseId = conversationIdToResponseId(conversationId);
    expect(responseIdToConversationId(responseId)).toBe(conversationId);
    expect(responseIdToConversationId("resp_nope")).toBeNull();

    const body = responsesSchema.parse({
      model: "mock-chat",
      instructions: "Be brief.",
      input: [
        { role: "user", content: [{ type: "input_text", text: "Weather?" }, { type: "input_image", image_url: "https://example.com/a.png" }] },
        { type: "function_call", call_id: "call_1", name: "get_weather", arguments: "{}" },
        { type: "function_call_output", call_id: "call_1", output: "sunny" },
      ],
      tools: [{ type: "function", name: "get_weather", parameters: { type: "object" } }],
      text: { format: { type: "json_schema", name: "r", schema: { type: "object" } } },
      max_output_tokens: 300,
      previous_response_id: responseId,
    });
    const chat = responsesToChatBody(body);
    expect(chat.conversation_id).toBe(conversationId);
    expect(chat.max_completion_tokens).toBe(300);
    expect(chat.messages[0]).toMatchObject({ role: "system", content: "Be brief." });
    expect(chat.tools?.[0].function.name).toBe("get_weather");
    expect(chat.response_format?.type).toBe("json_schema");

    const response = chatToResponsesObject({
      id: "chatcmpl-1", model: "mock-chat", conversation_id: conversationId, provider: "openai-compatible",
      choices: [{ message: { content: "Sunny." }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
    }, body);
    expect(response.id).toBe(responseId);
    expect(response.output_text).toBe("Sunny.");
    expect(response.usage).toMatchObject({ input_tokens: 10, output_tokens: 2 });
  });
});
