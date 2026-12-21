import { createPinnedProviderDispatcher } from "@/lib/provider-network";
import { ProviderError, type AdapterContext, type ProviderConfig } from "./types";

/**
 * Shared upstream HTTP for adapters. Every production request goes through
 * the SSRF-pinned dispatcher from provider-network (HTTPS only, public IPs,
 * DNS pinned, redirects refused). Tests inject `ctx.fetchImpl` to mock the
 * upstream without any network or spend.
 */

export function joinUrl(baseUrl: string, path: string): URL {
  const url = new URL(baseUrl);
  const [pathname, query] = path.split("?", 2);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/${pathname.replace(/^\//, "")}`;
  if (query) url.search = query;
  return url;
}

/** Strip a trailing version segment so adapters can append their own paths. */
export function stripVersionSuffix(baseUrl: string, versions: string[]): string {
  const url = new URL(baseUrl);
  const trimmed = url.pathname.replace(/\/$/, "");
  for (const version of versions) {
    if (trimmed === `/${version}` || trimmed.endsWith(`/${version}`)) {
      url.pathname = trimmed.slice(0, -version.length - 1) || "/";
      break;
    }
  }
  return url.toString().replace(/\/$/, "");
}

type FetchInit = RequestInit & { dispatcher?: unknown };

async function upstreamFetch(
  config: ProviderConfig,
  url: URL,
  init: { method: string; headers: Record<string, string>; body?: string },
  ctx: AdapterContext,
  model: string,
): Promise<Response> {
  const timeoutMs = ctx.timeoutMs ?? 90_000;
  const signal = ctx.signal ? AbortSignal.any([ctx.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  if (ctx.fetchImpl) {
    try {
      return await ctx.fetchImpl(url, { ...init, signal, redirect: "error" });
    } catch (error) {
      throw networkError(error, config, model, ctx);
    }
  }
  const prepared = await createPinnedProviderDispatcher(config.baseUrl);
  // Rebuild the target on the validated base so path joining stays on-host.
  const target = new URL(url.pathname + url.search, prepared.url.origin);
  try {
    const response = await fetch(target, { ...init, signal, redirect: "error", dispatcher: prepared.dispatcher } as FetchInit);
    // Keep the dispatcher alive until the body is consumed by the caller.
    const originalBody = response.body;
    if (originalBody) {
      const reader = originalBody.getReader();
      const wrapped = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (done) {
              await prepared.dispatcher.close().catch(() => undefined);
              controller.close();
            } else controller.enqueue(value);
          } catch (error) {
            await prepared.dispatcher.close().catch(() => undefined);
            controller.error(error);
          }
        },
        async cancel(reason) {
          try { await reader.cancel(reason); } finally { await prepared.dispatcher.close().catch(() => undefined); }
        },
      });
      return new Response(wrapped, { status: response.status, statusText: response.statusText, headers: response.headers });
    }
    await prepared.dispatcher.close().catch(() => undefined);
    return response;
  } catch (error) {
    await prepared.dispatcher.close().catch(() => undefined);
    throw networkError(error, config, model, ctx);
  }
}

function networkError(error: unknown, config: ProviderConfig, model: string, ctx: AdapterContext): ProviderError {
  if (error instanceof ProviderError) return error;
  const name = (error as { name?: string })?.name;
  const timedOut = name === "TimeoutError" || name === "AbortError";
  return new ProviderError(
    timedOut ? `Provider "${config.label}" timed out.` : `Could not reach provider "${config.label}".`,
    { status: timedOut ? 504 : 502, code: timedOut ? "provider_timeout" : "provider_unreachable", provider: config.type, model, requestId: ctx.requestId },
  );
}

export function parseRetryAfterMs(headers: Headers): number | undefined {
  const raw = headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 120_000);
  const at = Date.parse(raw);
  if (Number.isFinite(at)) return Math.max(0, Math.min(at - Date.now(), 120_000));
  return undefined;
}

/** Extract an honest, bounded error message from the three providers' envelopes. */
export function upstreamErrorMessage(body: unknown, status: number): { message: string; code?: string } {
  const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const error = record.error;
  if (typeof error === "string") return { message: error.slice(0, 500) };
  if (error && typeof error === "object") {
    const e = error as Record<string, unknown>;
    const message = typeof e.message === "string" ? e.message : undefined;
    const code = typeof e.code === "string" ? e.code : typeof e.type === "string" ? e.type : typeof e.status === "string" ? e.status : undefined;
    if (message) return { message: message.slice(0, 500), code };
  }
  if (typeof record.message === "string") return { message: record.message.slice(0, 500) };
  return { message: `Provider returned HTTP ${status}.` };
}

export async function fetchJson<T>(
  config: ProviderConfig,
  url: URL,
  init: { method: string; headers: Record<string, string>; body?: unknown },
  ctx: AdapterContext,
  model: string,
): Promise<T> {
  const response = await upstreamFetch(
    config,
    url,
    { method: init.method, headers: init.headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) },
    ctx,
    model,
  );
  const text = await response.text().catch(() => "");
  let parsed: unknown = {};
  try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = {}; }
  if (!response.ok) {
    const { message, code } = upstreamErrorMessage(parsed, response.status);
    throw new ProviderError(message, {
      status: response.status,
      code: code || "provider_error",
      provider: config.type,
      model,
      requestId: ctx.requestId,
      retryAfterMs: parseRetryAfterMs(response.headers),
    });
  }
  return parsed as T;
}

/** Open an SSE stream, throwing ProviderError before returning on HTTP errors. */
export async function fetchEventStream(
  config: ProviderConfig,
  url: URL,
  init: { headers: Record<string, string>; body: unknown },
  ctx: AdapterContext,
  model: string,
): Promise<AsyncIterable<{ event: string; data: string }>> {
  const response = await upstreamFetch(
    config,
    url,
    { method: "POST", headers: init.headers, body: JSON.stringify(init.body) },
    ctx,
    model,
  );
  if (!response.ok || !response.body) {
    const text = response.body ? await response.text().catch(() => "") : "";
    let parsed: unknown = {};
    try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = {}; }
    const { message, code } = upstreamErrorMessage(parsed, response.status || 502);
    throw new ProviderError(response.body ? message : "Provider returned an empty stream.", {
      status: response.ok ? 502 : response.status,
      code: code || "provider_error",
      provider: config.type,
      model,
      requestId: ctx.requestId,
      retryAfterMs: parseRetryAfterMs(response.headers),
    });
  }
  return parseEventStream(response.body);
}

export async function* parseEventStream(body: ReadableStream<Uint8Array>): AsyncIterable<{ event: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const rawEvent = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const parsed = parseEventBlock(rawEvent);
        if (parsed) yield parsed;
        boundary = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode();
    const parsed = parseEventBlock(buffer);
    if (parsed) yield parsed;
  } finally {
    try { await reader.cancel(); } catch { /* Stream already finished. */ }
    reader.releaseLock();
  }
}

function parseEventBlock(raw: string): { event: string; data: string } | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
  }
  if (!dataLines.length) return null;
  return { event, data: dataLines.join("\n") };
}

export function extraHeaders(config: ProviderConfig): Record<string, string> {
  return { ...(config.config.extraHeaders || {}) };
}
