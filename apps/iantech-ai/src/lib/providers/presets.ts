import type { ProviderType } from "./types";

/**
 * Well-known upstream presets for the admin UI. Model IDs are editable
 * examples only — use Discover models after saving/testing to sync the real
 * catalogue from the provider. Safe to import from client components.
 */
export type ProviderPreset = {
  id: string;
  label: string;
  type: ProviderType;
  baseUrl: string;
  exampleModels: string[];
  keyHint: string;
};

export const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: "openai", label: "OpenAI", type: "openai-compatible", baseUrl: "https://api.openai.com/v1", exampleModels: ["gpt-4o-mini", "gpt-4o", "text-embedding-3-small"], keyHint: "OpenAI API key (sk-…)" },
  { id: "deepseek", label: "DeepSeek", type: "openai-compatible", baseUrl: "https://api.deepseek.com/v1", exampleModels: ["deepseek-chat", "deepseek-reasoner"], keyHint: "DeepSeek API key" },
  { id: "groq", label: "Groq", type: "openai-compatible", baseUrl: "https://api.groq.com/openai/v1", exampleModels: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"], keyHint: "Groq API key (gsk_…)" },
  { id: "openrouter", label: "OpenRouter", type: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1", exampleModels: ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4"], keyHint: "OpenRouter API key (sk-or-…)" },
  { id: "anthropic", label: "Anthropic (Claude)", type: "anthropic", baseUrl: "https://api.anthropic.com", exampleModels: ["claude-sonnet-4-5", "claude-haiku-4-5"], keyHint: "Anthropic API key (sk-ant-…)" },
  { id: "gemini", label: "Google Gemini", type: "gemini", baseUrl: "https://generativelanguage.googleapis.com", exampleModels: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-embedding-001"], keyHint: "Google AI Studio API key" },
  { id: "custom", label: "Custom OpenAI-compatible", type: "openai-compatible", baseUrl: "https://", exampleModels: [], keyHint: "Upstream provider API key" },
];

export const DEFAULT_BASE_URLS: Record<ProviderType, string> = {
  "openai-compatible": "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
  gemini: "https://generativelanguage.googleapis.com",
};
