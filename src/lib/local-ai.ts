/**
 * Multi-engine local AI (no API keys).
 * Engines:
 *  - transformers: Transformers.js (ONNX, WebGPU/WASM)
 *  - webllm: WebLLM (MLC, WebGPU) — best quality
 *  - chrome: Chrome built-in LanguageModel (Gemini Nano)
 */
/** Browser-only engines. Heavy packages load on demand so the server build stays light. */

async function loadTransformersModule() {
  if (typeof window === "undefined") {
    throw new Error("Local Transformers models only run in the browser.");
  }
  const mod = await import("@huggingface/transformers");
  mod.env.allowLocalModels = true;
  mod.env.useBrowserCache = true;
  return mod;
}

export type Engine = "transformers" | "webllm" | "chrome";

export type TransformersModel =
  | "HuggingFaceTB/SmolLM2-360M-Instruct"
  | "HuggingFaceTB/SmolLM2-135M-Instruct"
  | "onnx-community/Qwen2.5-0.5B-Instruct"
  | "onnx-community/Phi-3.5-mini-instruct";

export type WebLLMModel =
  | "Llama-3.2-1B-Instruct-q4f16_1-MLC"
  | "Llama-3.2-3B-Instruct-q4f16_1-MLC"
  | "Qwen2.5-1.5B-Instruct-q4f16_1-MLC"
  | "Phi-3.5-mini-instruct-q4f16_1-MLC"
  | "gemma-2-2b-it-q4f16_1-MLC";

export type LocalModelId = TransformersModel | WebLLMModel | "chrome-nano";

export type LoadProgress = {
  status: string;
  progress?: number;
  text?: string;
};

type EngineInstance = {
  engine: Engine;
  model: LocalModelId;
  generate: (prompt: string, opts: { maxNewTokens?: number; temperature?: number }) => Promise<string>;
  stream?: (prompt: string, opts: { maxNewTokens?: number; temperature?: number; onToken: (token: string) => void }) => Promise<string>;
  unload?: () => Promise<void>;
};

let current: EngineInstance | null = null;
let loading: Promise<EngineInstance> | null = null;

export const ENGINES: {
  id: Engine;
  label: string;
  models: { id: LocalModelId; label: string; note: string }[];
}[] = [
  {
    id: "chrome",
    label: "Chrome built-in (Gemini Nano)",
    models: [{ id: "chrome-nano", label: "Gemini Nano", note: "Zero download if already in Chrome · fastest start" }],
  },
  {
    id: "webllm",
    label: "WebLLM (powerful WebGPU)",
    models: [
      { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC", label: "Llama 3.2 1B", note: "Fast, good quality (~800 MB)" },
      { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", label: "Qwen2.5 1.5B", note: "Strong multilingual (~1 GB)" },
      { id: "Phi-3.5-mini-instruct-q4f16_1-MLC", label: "Phi-3.5 Mini", note: "Excellent reasoning (~2 GB)" },
      { id: "Llama-3.2-3B-Instruct-q4f16_1-MLC", label: "Llama 3.2 3B", note: "Higher quality (~2 GB)" },
      { id: "gemma-2-2b-it-q4f16_1-MLC", label: "Gemma 2 2B", note: "Google's efficient model (~1.5 GB)" },
    ],
  },
  {
    id: "transformers",
    label: "Transformers.js (compatible)",
    models: [
      { id: "HuggingFaceTB/SmolLM2-360M-Instruct", label: "SmolLM2 360M", note: "Best small balance (~200 MB)" },
      { id: "HuggingFaceTB/SmolLM2-135M-Instruct", label: "SmolLM2 135M", note: "Tiny & fast (~80 MB)" },
      { id: "onnx-community/Qwen2.5-0.5B-Instruct", label: "Qwen2.5 0.5B", note: "Solid reasoning (~300 MB)" },
      { id: "onnx-community/Phi-3.5-mini-instruct", label: "Phi-3.5 Mini (ONNX)", note: "Larger ONNX option" },
    ],
  },
];

export async function checkChromeAI(): Promise<"available" | "downloadable" | "unavailable"> {
  if (typeof window === "undefined" || !("LanguageModel" in window)) return "unavailable";
  try {
    // @ts-expect-error Chrome built-in
    const availability = await window.LanguageModel.availability();
    if (availability === "available") return "available";
    if (availability === "downloadable" || availability === "downloading") return "downloadable";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

async function loadTransformers(modelId: TransformersModel, onProgress?: (p: LoadProgress) => void): Promise<EngineInstance> {
  onProgress?.({ status: "initiate" });
  const { pipeline } = await loadTransformersModule();
  const pipe = await pipeline("text-generation", modelId, {
    dtype: "q4",
    progress_callback: (progress: any) => {
      onProgress?.({
        status: progress.status,
        progress: progress.progress,
        text: progress.file,
      });
    },
  });
  return {
    engine: "transformers",
    model: modelId,
    generate: async (prompt, opts) => {
      const result = await pipe(prompt, {
        max_new_tokens: opts.maxNewTokens ?? 512,
        temperature: opts.temperature ?? 0.7,
        do_sample: true,
        top_p: 0.9,
        repetition_penalty: 1.1,
      });
      const first = Array.isArray(result) ? result[0] : result;
      const generated = (first as { generated_text?: unknown } | undefined)?.generated_text;
      const text = typeof generated === "string" ? generated : String(generated ?? "");
      return text.startsWith(prompt) ? text.slice(prompt.length).trim() : text.trim();
    },
  };
}

async function loadWebLLM(modelId: WebLLMModel, onProgress?: (p: LoadProgress) => void): Promise<EngineInstance> {
  if (typeof window === "undefined") {
    throw new Error("WebLLM only runs in the browser.");
  }
  const { CreateMLCEngine } = await import("@mlc-ai/web-llm");
  onProgress?.({ status: "initiate" });
  const engine = await CreateMLCEngine(modelId, {
    initProgressCallback: (report: any) => {
      onProgress?.({
        status: "progress",
        progress: report.progress,
        text: report.text,
      });
    },
  });
  return {
    engine: "webllm",
    model: modelId,
    generate: async (prompt, opts) => {
      const reply = await engine.chat.completions.create({
        messages: [{ role: "user", content: prompt }],
        temperature: opts.temperature ?? 0.7,
        max_tokens: opts.maxNewTokens ?? 512,
      });
      return reply.choices[0]?.message?.content?.trim() ?? "";
    },
    stream: async (prompt, opts) => {
      const stream = await engine.chat.completions.create({
        messages: [{ role: "user", content: prompt }],
        temperature: opts.temperature ?? 0.7,
        max_tokens: opts.maxNewTokens ?? 512,
        stream: true,
      });
      let full = "";
      for await (const chunk of stream) {
        const token = chunk.choices[0]?.delta?.content ?? "";
        if (token) {
          full += token;
          opts.onToken(token);
        }
      }
      return full.trim();
    },
    unload: async () => {
      await engine.unload();
    },
  };
}

async function loadChrome(onProgress?: (p: LoadProgress) => void): Promise<EngineInstance> {
  onProgress?.({ status: "initiate" });
  const status = await checkChromeAI();
  if (status === "unavailable") {
    throw new Error("Chrome built-in AI is not available in this browser.");
  }
  // @ts-expect-error Chrome built-in
  const session = await window.LanguageModel.create({
    monitor(m: any) {
      m.addEventListener("downloadprogress", (e: any) => {
        onProgress?.({ status: "progress", progress: e.loaded, text: "Downloading Gemini Nano…" });
      });
    },
  });
  onProgress?.({ status: "ready" });
  return {
    engine: "chrome",
    model: "chrome-nano",
    generate: async (prompt, opts) => {
      const result = await session.prompt(prompt, {
        temperature: opts.temperature ?? 0.7,
      });
      return String(result).trim();
    },
    unload: async () => {
      session.destroy?.();
    },
  };
}

export async function generateWithEngine(
  engine: Engine,
  modelId: LocalModelId,
  prompt: string,
  opts: {
    maxNewTokens?: number;
    temperature?: number;
    onProgress?: (p: LoadProgress) => void;
    onToken?: (token: string) => void;
  } = {},
): Promise<string> {
  if (current && (current.engine !== engine || current.model !== modelId)) {
    await current.unload?.();
    current = null;
  }
  if (!current) {
    if (!loading) {
      loading = (async () => {
        if (engine === "chrome") return loadChrome(opts.onProgress);
        if (engine === "webllm") return loadWebLLM(modelId as WebLLMModel, opts.onProgress);
        return loadTransformers(modelId as TransformersModel, opts.onProgress);
      })();
    }
    try {
      current = await loading;
    } finally {
      loading = null;
    }
  }
  opts.onProgress?.({ status: "ready" });
  if (opts.onToken && current.stream) {
    return current.stream(prompt, {
      maxNewTokens: opts.maxNewTokens,
      temperature: opts.temperature,
      onToken: opts.onToken,
    });
  }
  return current.generate(prompt, {
    maxNewTokens: opts.maxNewTokens,
    temperature: opts.temperature,
  });
}

export async function unloadCurrentEngine(): Promise<void> {
  if (current) {
    await current.unload?.();
    current = null;
  }
}

export async function summarizeWithChrome(text: string): Promise<string> {
  const status = await checkChromeAI();
  if (status === "unavailable") throw new Error("Chrome AI unavailable");
  // @ts-expect-error Chrome built-in
  const session = await window.LanguageModel.create();
  try {
    return String(await session.prompt(`Summarise this for a Kenyan JSS teacher:\n\n${text}`)).trim();
  } finally {
    session.destroy?.();
  }
}
