/**
 * Server-only IAN TECH AI client for MovieBox.
 *
 * Do not import this module into browser/client bundles.
 * Required server environment variables:
 *   IANTECH_AI_BASE_URL=https://iantech-ai.vercel.app
 *   IANTECH_AI_API_KEY=ITAI_...
 */

export type IANMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
};

type IANErrorPayload = {
  error?: { message?: string; type?: string; code?: string };
};

export type IANChatResponse = {
  id: string;
  object: "chat.completion";
  created: number;
  conversation_id?: string;
  model: string;
  provider: string;
  choices: Array<{
    index: number;
    message: { role: "assistant"; content: string };
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    estimated_cost_usd?: number;
  };
};

export type IANGenerateResponse = {
  id?: string;
  object?: string;
  document?: unknown;
  provider?: string;
  model?: string;
  usage?: Record<string, unknown>;
};

export class IANTechAIError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "IANTechAIError";
  }
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not configured on the server.`);
  return value;
}

function baseUrl(): string {
  return requiredEnv("IANTECH_AI_BASE_URL").replace(/\/+$/, "");
}

function apiKey(): string {
  const value = requiredEnv("IANTECH_AI_API_KEY");
  if (!/^ITAI_[A-Za-z0-9_-]{20,}$/.test(value)) {
    throw new Error("IANTECH_AI_API_KEY is not a valid IAN TECH AI key.");
  }
  return value;
}

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => ({}));
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("accept", "application/json");
  headers.set("authorization", `Bearer ${apiKey()}`);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");

  const response = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(90_000),
  });
  const payload = await readJson(response);
  const requestId = response.headers.get("x-request-id") ?? undefined;

  if (!response.ok) {
    const error = payload as IANErrorPayload;
    throw new IANTechAIError(
      error.error?.message || `IAN TECH AI returned HTTP ${response.status}.`,
      response.status,
      error.error?.code,
      requestId,
    );
  }
  return payload as T;
}

export function ianTechAI() {
  return {
    async health() {
      // Health is public, but using the same base URL validates deployment reachability.
      const response = await fetch(`${baseUrl()}/api/v1/health`, {
        signal: AbortSignal.timeout(10_000),
      });
      const payload = await readJson(response);
      if (!response.ok) throw new IANTechAIError(`IAN TECH AI health check failed with HTTP ${response.status}.`, response.status);
      return payload;
    },

    async models() {
      return request<{ object: "list"; data: Array<{ id: string; object?: string }> }>("/api/v1/models", {
        method: "GET",
      });
    },

    async chat(input: {
      messages: IANMessage[];
      model?: string;
      temperature?: number;
      max_tokens?: number;
      response_format?: { type: "json_object" | "text" };
      collection_ids?: string[];
      task_type?: string;
    }) {
      if (!input.messages?.length) throw new Error("At least one chat message is required.");
      return request<IANChatResponse>("/api/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ ...input, stream: false }),
      });
    },

    async generate(input: {
      type: "scheme" | "lesson-plan" | "notes" | "revision" | "examination" | "marking-scheme" | "report" | "school-document";
      subject?: string;
      grade?: string;
      term?: string;
      instructions?: string;
      [key: string]: unknown;
    }) {
      return request<IANGenerateResponse>("/api/v1/generate", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
  };
}
