import { z } from "zod";

export const modelMetaSchema = z.object({
  model: z.string().trim().min(1).max(200),
  displayName: z.string().max(200).optional(),
  tasks: z.array(z.enum(["chat", "embedding", "image", "document"])).max(4).optional(),
  capabilities: z.object({
    chat: z.boolean().optional(), embedding: z.boolean().optional(), image: z.boolean().optional(),
    vision: z.boolean().optional(), tools: z.boolean().optional(), json: z.boolean().optional(), streaming: z.boolean().optional(),
  }).optional(),
  pricing: z.object({
    inputPerMillion: z.number().min(0).max(100_000).optional(),
    outputPerMillion: z.number().min(0).max(100_000).optional(),
    embeddingPerMillion: z.number().min(0).max(100_000).optional(),
    imagePerUnit: z.number().min(0).max(100_000).optional(),
  }).optional(),
  priority: z.number().int().min(1).max(1000).optional(),
  isDefault: z.boolean().optional(),
  enabled: z.boolean().optional(),
  contextWindow: z.number().int().positive().max(100_000_000).optional(),
  maxOutputTokens: z.number().int().positive().max(10_000_000).optional(),
}).strict();

export const providerConfigSchema = z.object({
  anthropicVersion: z.string().max(32).optional(),
  apiVersion: z.string().max(32).optional(),
  organization: z.string().max(200).optional(),
  project: z.string().max(200).optional(),
  extraHeaders: z.record(z.string().max(100), z.string().max(500)).optional(),
}).strict();

export const saveProviderSchema = z.object({
  provider: z.enum(["openai-compatible", "anthropic", "gemini"]),
  label: z.string().trim().min(2).max(120),
  baseUrl: z.string().url().max(500).optional(),
  apiKey: z.string().min(12).max(4096).optional(),
  models: z.array(z.string().trim().min(1).max(200)).min(1).max(200),
  defaultModel: z.string().min(1).max(200),
  failoverPriority: z.number().int().min(1).max(1000).default(100),
  enabled: z.boolean().optional(),
  config: providerConfigSchema.optional(),
  modelMeta: z.array(modelMetaSchema).max(200).optional(),
}).strict();

export const updateProviderSchema = saveProviderSchema.partial().extend({
  enabled: z.boolean().optional(),
}).strict();

export const testProviderSchema = z.object({
  probe: z.enum(["models", "chat"]).default("models"),
  model: z.string().max(200).optional(),
}).strict();

export const discoverSchema = z.object({
  sync: z.boolean().default(false),
  enable: z.boolean().default(false),
}).strict();

export const providerParamsSchema = z.object({ id: z.coerce.number().int().positive() });

export function adminError(error: unknown, fallback: string) {
  const status = Number((error as { status?: number })?.status) || 400;
  const message = error instanceof z.ZodError
    ? error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; ").slice(0, 500)
    : error instanceof Error ? error.message : fallback;
  return { message, status };
}
