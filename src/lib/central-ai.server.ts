import { env } from "@/lib/env.server";

export type CentralAiTask = "scheme" | "lesson-plan" | "notes" | "revision";

export type CentralAiResult = {
  content: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  requestId: string;
};

type CentralAiConfig = {
  baseUrl: string;
  apiKey: string;
  mode: "central" | "local";
  fallback: boolean;
  collectionIds: string[];
};

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value == null) return fallback;
  return /^(1|true|yes|on)$/i.test(value);
}

function parseCollectionIds(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item),
    )
    .slice(0, 10);
}

export function centralAiConfig(): CentralAiConfig {
  const baseUrl = (env("IANTECH_AI_BASE_URL") ?? "").replace(/\/+$/, "");
  const apiKey = env("IANTECH_AI_API_KEY") ?? "";
  const requestedMode = (env("IANTECH_AI_MODE") ?? "local").toLowerCase();
  const mode = requestedMode === "central" && baseUrl && apiKey ? "central" : "local";
  return {
    baseUrl,
    apiKey,
    mode,
    fallback: bool(env("IANTECH_AI_FALLBACK_LOCAL"), true),
    collectionIds: parseCollectionIds(env("IANTECH_AI_COLLECTION_IDS")),
  };
}

export function centralAiEnabled(): boolean {
  return centralAiConfig().mode === "central";
}

export function centralAiFallbackEnabled(): boolean {
  return centralAiConfig().fallback;
}

export function centralAiTask(kind: "scheme" | "lesson" | "notes" | "revision"): CentralAiTask {
  return kind === "lesson" ? "lesson-plan" : kind;
}

export async function completeWithCentralAi(input: {
  system: string;
  user: string;
  task: CentralAiTask;
  model?: string;
  temperature?: number;
  maxTokens: number;
}): Promise<CentralAiResult> {
  const config = centralAiConfig();
  if (config.mode !== "central")
    throw new Error("Central IAN TECH AI is not enabled or configured.");
  const response = await fetch(`${config.baseUrl}/api/v1/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: input.model,
      messages: [
        { role: "system", content: input.system },
        { role: "user", content: input.user },
      ],
      temperature: input.temperature,
      max_tokens: input.maxTokens,
      response_format: { type: "json_object" },
      ...(config.collectionIds.length
        ? { collection_ids: config.collectionIds, task_type: input.task }
        : {}),
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const requestId = response.headers.get("x-request-id") ?? "";
  const payload = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    provider?: string;
    model?: string;
    choices?: { message?: { content?: unknown } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  if (!response.ok) {
    const error = new Error(
      payload.error?.message || `Central AI returned HTTP ${response.status}`,
    );
    Object.assign(error, { status: response.status, requestId });
    throw error;
  }
  const content =
    typeof payload.choices?.[0]?.message?.content === "string"
      ? payload.choices[0].message.content
      : "";
  if (!content.trim()) throw new Error("Central AI returned an empty document.");
  return {
    content,
    provider: payload.provider || "central",
    model: payload.model || input.model || "default",
    promptTokens: Number(payload.usage?.prompt_tokens || 0),
    completionTokens: Number(payload.usage?.completion_tokens || 0),
    requestId,
  };
}
