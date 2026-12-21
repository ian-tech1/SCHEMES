import { anthropicAdapter } from "./anthropic";
import { geminiAdapter } from "./gemini";
import { openAiCompatibleAdapter } from "./openai-compatible";
import type { ProviderAdapter, ProviderType } from "./types";

export const ADAPTERS: Record<ProviderType, ProviderAdapter> = {
  "openai-compatible": openAiCompatibleAdapter,
  anthropic: anthropicAdapter,
  gemini: geminiAdapter,
};

export function adapterFor(type: string): ProviderAdapter {
  return ADAPTERS[(type as ProviderType)] || openAiCompatibleAdapter;
}

export * from "./types";
export * from "./routing";
export * from "./presets";
