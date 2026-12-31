/**
 * Provider slot registry: 28 providers already defined in
 * ai-provider-types.ts, each with up to MAX_API_KEYS_PER_PROVIDER (12)
 * keys in the saved encrypted ring or AI_PROVIDER_KEYS_JSON.
 *
 * Gap fixed here: today only MANUS_API_KEY is read as an individual
 * host variable. A key pasted into Vercel as e.g. GEMINI_API_KEY is
 * silently ignored. This map lets every provider also be configured
 * by its conventional individual variable name(s), in every Vercel
 * project (all 3 Schemes sites) and environment (Production+Preview).
 *
 * Values are read server-side only and never returned to the client;
 * status reporting exposes names/counts only. No accounts or keys are
 * created by this code, and rotation is only among keys Ian legitimately
 * owns, respecting each provider's terms and quotas.
 */

export const AI_PROVIDER_ENV_NAMES: Record<string, string[]> = {
  manus: ["MANUS_API_KEY", "MANUS_API_KEY_2"],
  grok: ["XAI_API_KEY", "XAI_API_KEY_2", "XAI_API_KEY_3", "GROK_API_KEY"],
  gemini: ["GEMINI_API_KEY", "GEMINI_API_KEY_2", "GEMINI_API_KEY_3", "GOOGLE_GENERATIVE_AI_API_KEY"],
  groq: ["GROQ_API_KEY", "GROQ_API_KEY_2", "GROQ_API_KEY_3"],
  openrouter: ["OPENROUTER_API_KEY", "OPENROUTER_API_KEY_2"],
  claude: ["ANTHROPIC_API_KEY", "CLAUDE_API_KEY"],
  ollama: ["OLLAMA_API_KEY"],
  cloudflare: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_API_KEY"],
  deepseek: ["DEEPSEEK_API_KEY", "DEEPSEEK_API_KEY_2"],
  together: ["TOGETHER_API_KEY", "TOGETHER_API_KEY_2"],
  mistral: ["MISTRAL_API_KEY", "MISTRAL_API_KEY_2"],
  fireworks: ["FIREWORKS_API_KEY", "FIREWORKS_API_KEY_2"],
  openai: ["OPENAI_API_KEY", "OPENAI_API_KEY_2"],
  perplexity: ["PERPLEXITY_API_KEY", "PERPLEXITY_API_KEY_2"],
  huggingface: ["HF_TOKEN", "HUGGINGFACE_API_KEY"],
  sambanova: ["SAMBANOVA_API_KEY", "SAMBANOVA_API_KEY_2"],
  cerebras: ["CEREBRAS_API_KEY", "CEREBRAS_API_KEY_2"],
  hyperbolic: ["HYPERBOLIC_API_KEY"],
  novita: ["NOVITA_API_KEY"],
  siliconflow: ["SILICONFLOW_API_KEY"],
  nvidia: ["NVIDIA_API_KEY"],
  featherless: ["FEATHERLESS_API_KEY"],
  moonshot: ["MOONSHOT_API_KEY"],
  qwen: ["DASHSCOPE_API_KEY", "QWEN_API_KEY"],
  zhipu: ["ZHIPU_API_KEY", "GLM_API_KEY"],
  lepton: ["LEPTON_API_KEY"],
  ai21: ["AI21_API_KEY"],
  cohere: ["COHERE_API_KEY"],
  replit: ["REPLIT_API_KEY"], minimax: ["MINIMAX_API_KEY"], stepfun: ["STEPFUN_API_KEY"], ark: ["ARK_API_KEY"], qianfan: ["QIANFAN_API_KEY"], baichuan: ["BAICHUAN_API_KEY"], yi: ["YI_API_KEY"], voyage: ["VOYAGE_API_KEY"], jina: ["JINA_API_KEY"], tavily: ["TAVILY_API_KEY"], exa: ["EXA_API_KEY"], replicate: ["REPLICATE_API_TOKEN"], fal: ["FAL_KEY"], "azure-openai": ["AZURE_OPENAI_API_KEY"], bedrock: ["AWS_BEDROCK_API_KEY"], vertex: ["GOOGLE_VERTEX_API_KEY"],
};

/** Cloudflare additionally needs its account id (already used in code). */
export const AI_PROVIDER_EXTRA_ENV: Record<string, string[]> = {
  cloudflare: ["CLOUDFLARE_ACCOUNT_ID"],
  ollama: ["OLLAMA_BASE_URL"],
};
export const AI_KEY_SLOT_COUNT = Object.values(AI_PROVIDER_ENV_NAMES).reduce((n, names) => n + names.length, 0);
export const LOCAL_AI_FALLBACK_ENV = ["OLLAMA_BASE_URL", "LM_STUDIO_BASE_URL", "LLAMA_CPP_BASE_URL", "VLLM_BASE_URL"] as const;

export type EnvLike = Record<string, string | undefined>;

/** Keys from individual host variables, per provider. Server-side only. */
export function hostEnvKeyRing(env: EnvLike): Record<string, string[]> {
  const ring: Record<string, string[]> = {};
  for (const [provider, names] of Object.entries(AI_PROVIDER_ENV_NAMES)) {
    const keys: string[] = [];
    for (const name of names) {
      const value = env[name]?.trim();
      // Support comma-separated lists so several legit keys can live in
      // one variable without needing AI_PROVIDER_KEYS_JSON.
      if (value) keys.push(...value.split(",").map((k) => k.trim()).filter(Boolean));
    }
    const unique = [...new Set(keys)];
    if (unique.length) ring[provider] = unique;
  }
  return ring;
}

/** Merge rings (host env, host JSON, saved) without duplicating a key. */
export function mergeKeyRings(
  ...rings: Array<Record<string, string[] | undefined>>
): Record<string, string[]> {
  const merged: Record<string, string[]> = {};
  for (const ring of rings) {
    for (const [provider, keys] of Object.entries(ring)) {
      if (!keys?.length) continue;
      const existing = new Set(merged[provider] ?? []);
      for (const key of keys) {
        const clean = key.trim();
        if (clean) existing.add(clean);
      }
      merged[provider] = [...existing];
    }
  }
  return merged;
}

/** Admin-safe status: variable names present/missing and counts only. */
export function providerEnvStatus(env: EnvLike): Array<{
  provider: string;
  configured: boolean;
  keyCount: number;
  variableNames: string[];
  missingExtra: string[];
}> {
  const ring = hostEnvKeyRing(env);
  return Object.entries(AI_PROVIDER_ENV_NAMES).map(([provider, names]) => {
    const localOllamaReady = provider === "ollama" && Boolean(env.OLLAMA_BASE_URL?.trim());
    return {
      provider,
      configured: Boolean(ring[provider]?.length) || localOllamaReady,
      keyCount: ring[provider]?.length ?? (localOllamaReady ? 1 : 0),
      variableNames: names,
      missingExtra: (AI_PROVIDER_EXTRA_ENV[provider] ?? []).filter((name) => !env[name]?.trim()),
    };
  });
}
