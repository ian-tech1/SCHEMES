import { randomUUID } from "node:crypto";
import { rows } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { createPinnedProviderDispatcher } from "@/lib/provider-network";
import type { Agent } from "undici";

export type ChatMessage = { role: "system" | "user" | "assistant" | "tool"; content: string };
export type ProviderResult = {
  id: string; provider: string; model: string; content: string; promptTokens: number; completionTokens: number; finishReason: string; raw: unknown;
};
type ProviderRow = { id: number; provider: string; label: string; base_url: string; encrypted_api_key: string; models: string | string[]; default_model: string; failover_priority: number };
type ChatInput = { messages: ChatMessage[]; model?: string; providerId?: number; temperature?: number; maxTokens?: number; jsonMode?: boolean; stream?: boolean };
type NonStreamOutput = { result: ProviderResult; providerId: number };
type StreamOutput = { response: Response; provider: string; model: string; requestId: string; providerId: number; dispatcher: Agent };

function parseModels(value: string | string[]): string[] {
  try {
    const parsed = Array.isArray(value) ? value : JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((model): model is string => typeof model === "string") : [];
  } catch {
    return [];
  }
}

async function getProviders(providerId?: number): Promise<ProviderRow[]> {
  const configured = await rows<ProviderRow>("SELECT id,provider,label,base_url,encrypted_api_key,models,default_model,failover_priority FROM provider_settings WHERE enabled=1 ORDER BY failover_priority,id");
  if (providerId && !configured.some((provider) => provider.id === providerId)) {
    throw Object.assign(new Error("The requested provider is not configured or enabled."), { status: 400 });
  }
  return providerId ? configured.filter((provider) => provider.id === providerId) : configured;
}

export async function listConfiguredModels() {
  const configured = await getProviders();
  return configured.flatMap((provider) => parseModels(provider.models).map((model) => ({ id: model, object: "model", provider: provider.provider, provider_id: provider.id, label: provider.label })));
}

function retryable(error: unknown): boolean {
  const status = Number((error as { status?: number })?.status);
  return !status || status === 401 || status === 403 || status === 408 || status === 409 || status === 429 || status >= 500;
}

function providerError(message: string, status: number, details: { provider: string; model: string; requestId: string }) {
  return Object.assign(new Error(message), { status, ...details });
}

export function completeChat(input: ChatInput & { stream: true }): Promise<StreamOutput>;
export function completeChat(input: ChatInput & { stream?: false }): Promise<NonStreamOutput>;
export function completeChat(input: ChatInput): Promise<NonStreamOutput | StreamOutput>;
export async function completeChat(input: ChatInput): Promise<NonStreamOutput | StreamOutput> {
  const providers = await getProviders(input.providerId);
  if (!providers.length) throw new Error("No AI provider is configured. Add an upstream provider in Admin → Providers.");
  const requestId = randomUUID();
  let lastError: unknown;
  let skippedForModel = false;
  let attempted = 0;

  for (const provider of providers) {
    const model = input.model || provider.default_model;
    if (!parseModels(provider.models).includes(model)) {
      skippedForModel = true;
      continue;
    }
    attempted++;
    let dispatcher: Agent | undefined;
    try {
      const prepared = await createPinnedProviderDispatcher(provider.base_url);
      dispatcher = prepared.dispatcher;
      const endpoint = new URL(prepared.url);
      endpoint.pathname = `${endpoint.pathname.replace(/\/$/, "")}/chat/completions`;
      const key = decryptSecret(provider.encrypted_api_key);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-request-id": requestId },
        body: JSON.stringify({ model, messages: input.messages, temperature: input.temperature ?? 0.4, max_tokens: input.maxTokens ?? 2200, ...(input.jsonMode ? { response_format: { type: "json_object" } } : {}), ...(input.stream ? { stream: true, stream_options: { include_usage: true } } : {}) }),
        signal: AbortSignal.timeout(90_000),
        redirect: "error",
        dispatcher,
      } as RequestInit & { dispatcher: Agent });
      if (!response.ok) {
        let message = `Provider returned HTTP ${response.status}.`;
        try {
          const body = await response.json() as { error?: { message?: string } | string };
          const detail = typeof body.error === "string" ? body.error : body.error?.message;
          if (detail) message = detail.slice(0, 500);
        } catch { /* Keep the bounded status message. */ }
        throw providerError(message, response.status, { provider: provider.provider, model, requestId });
      }
      if (input.stream) {
        if (!response.body) throw providerError("Provider returned an empty stream.", 502, { provider: provider.provider, model, requestId });
        return { response, provider: provider.provider, model, requestId, providerId: provider.id, dispatcher };
      }
      try {
        const body = await response.json() as { id?: string; choices?: { message?: { content?: string | null }; finish_reason?: string | null }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
        const content = body.choices?.[0]?.message?.content;
        if (typeof content !== "string") throw providerError("The provider response did not contain a text answer.", 502, { provider: provider.provider, model, requestId });
        return { result: { id: body.id || requestId, provider: provider.provider, model, content, promptTokens: Number(body.usage?.prompt_tokens || 0), completionTokens: Number(body.usage?.completion_tokens || 0), finishReason: body.choices?.[0]?.finish_reason || "stop", raw: body }, providerId: provider.id };
      } finally {
        await dispatcher.close();
      }
    } catch (error) {
      if (dispatcher) await dispatcher.close().catch(() => undefined);
      lastError = error;
      if (!retryable(error) || provider === providers[providers.length - 1]) throw error;
    }
  }

  if (!attempted && skippedForModel) throw Object.assign(new Error("The requested model is not enabled on any configured provider."), { status: 400 });
  if (lastError) throw lastError;
  throw new Error("No configured provider supports the requested model.");
}

export async function providerHealth() {
  const configured = await rows<{ id: number; provider: string; label: string; enabled: number; default_model: string; failover_priority: number }>("SELECT id,provider,label,enabled,default_model,failover_priority FROM provider_settings ORDER BY failover_priority,id");
  return configured.map((row) => ({ id: row.id, provider: row.provider, label: row.label, enabled: Boolean(row.enabled), defaultModel: row.default_model, failoverPriority: Number(row.failover_priority) }));
}

export async function callProviderJson(input: { endpoint: "embeddings" | "images/generations"; body: Record<string, unknown>; model?: string; providerId?: number }) {
  const providers = await getProviders(input.providerId);
  if (!providers.length) throw new Error("No AI provider is configured. Add an upstream provider in Admin → Providers.");
  let lastError: unknown;
  for (const provider of providers) {
    const model = input.model || provider.default_model;
    if (!parseModels(provider.models).includes(model)) continue;
    let dispatcher: Agent | undefined;
    try {
      const prepared = await createPinnedProviderDispatcher(provider.base_url);
      dispatcher = prepared.dispatcher;
      const endpoint = new URL(prepared.url);
      endpoint.pathname = `${endpoint.pathname.replace(/\/$/, "")}/${input.endpoint}`;
      const key = decryptSecret(provider.encrypted_api_key);
      const response = await fetch(endpoint, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-request-id": randomUUID() }, body: JSON.stringify({ ...input.body, model }), signal: AbortSignal.timeout(90_000), redirect: "error", dispatcher } as RequestInit & { dispatcher: Agent });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = (body as { error?: { message?: string } | string }).error;
        throw providerError(typeof detail === "string" ? detail : detail?.message || `Provider returned HTTP ${response.status}.`, response.status, { provider: provider.provider, model, requestId: response.headers.get("x-request-id") || "" });
      }
      return { body, provider: provider.provider, model, providerId: provider.id };
    } catch (error) {
      lastError = error;
      if (!retryable(error) || provider === providers[providers.length - 1]) throw error;
    } finally {
      if (dispatcher) await dispatcher.close().catch(() => undefined);
    }
  }
  throw lastError || new Error("No configured provider supports the requested model.");
}
