import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { aiProviderConfiguredModel, buildGenerationPrompt, documentTimeout, hostAiProviderKey, hostAiProviderKeyStatus, notesSchema, probeAiProviderKey, writeCbe, type Brief } from "./ai.server.ts";
import { AI_PROVIDER_SETUP_INFO } from "./ai-provider-types.ts";

const originalFetch = globalThis.fetch;
process.env.DISABLE_PUBLIC_RESEARCH = "true";
const brief: Brief = {
  kind: "notes",
  levelLabel: "Primary",
  grade: "Grade 4",
  subject: "English",
  strand: "Reading",
  substrand: "Comprehension",
  substrands: [],
  term: "Term 2",
  year: 2026,
  weekFrom: 1,
  weekTo: 1,
  lessonsPerWeek: 1,
  pathway: "",
  startFrom: "",
  endAt: "",
  stream: "",
  schoolName: "Example School",
  depth: "summary",
  textbooks: "",
  assessmentMethods: [],
  lessonMinutes: 40,
};

test("provider attempts use bounded document timeouts while preserving full-note generation", () => {
  assert.equal(documentTimeout({ ...brief, depth: "full" }), 60_000);
  assert.equal(documentTimeout({ ...brief, kind: "revision", depth: "full" }), 45_000);
  assert.equal(documentTimeout({ ...brief, kind: "scheme", depth: "full" }), 40_000);
  assert.equal(documentTimeout({ ...brief, depth: "summary" }), 25_000);
  assert.match(notesSchema({ ...brief, depth: "full" }), /at least 4 distinct fully worked examples per sub-strand/i);
  assert.match(notesSchema({ ...brief, depth: "full" }), /at least 12 mixed-difficulty practice questions per sub-strand/i);
});

test("visible provider setup defaults match the server's model routing defaults", () => {
  const previous = new Map<string, string | undefined>();
  for (const setup of Object.values(AI_PROVIDER_SETUP_INFO)) {
    if (setup?.modelEnv && !previous.has(setup.modelEnv)) {
      previous.set(setup.modelEnv, process.env[setup.modelEnv]);
      delete process.env[setup.modelEnv];
    }
  }
  try {
    for (const [provider, setup] of Object.entries(AI_PROVIDER_SETUP_INFO)) {
      if (!setup?.defaultModel) continue;
      assert.equal(aiProviderConfiguredModel(provider as keyof typeof AI_PROVIDER_SETUP_INFO), setup.defaultModel, `${provider} model shown to owners must match server routing`);
      assert.ok(setup.endpoint.length > 8);
      assert.ok(setup.keyEnv.length > 2);
    }
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("host key health summary exposes variable configuration and counts, never key values", () => {
  const previous = {
    manus: process.env.MANUS_API_KEY,
    mistral: process.env.MISTRAL_API_KEY,
    ring: process.env.AI_PROVIDER_KEYS_JSON,
  };
  process.env.MANUS_API_KEY = "host-manus-private-key";
  process.env.MISTRAL_API_KEY = "host-mistral-private-key";
  process.env.AI_PROVIDER_KEYS_JSON = JSON.stringify({ groq: ["host-groq-private-key"] });
  const status = hostAiProviderKeyStatus();
  assert.equal(status.manusApiKeyConfigured, true);
  assert.equal(status.providerKeysVariableConfigured, true);
  assert.equal(status.keyCounts.groq, 1);
  assert.equal(status.keyCounts.manus, 1);
  assert.equal(status.keyCounts.mistral, 1);
  assert.equal(hostAiProviderKey("mistral", 0), "host-mistral-private-key");
  assert.equal(JSON.stringify(status).includes("private-key"), false);
  assert.equal(hostAiProviderKey("manus", 0), "host-manus-private-key");
  assert.equal(hostAiProviderKey("groq", 0), "host-groq-private-key");
  if (previous.manus === undefined) delete process.env.MANUS_API_KEY;
  else process.env.MANUS_API_KEY = previous.manus;
  if (previous.mistral === undefined) delete process.env.MISTRAL_API_KEY;
  else process.env.MISTRAL_API_KEY = previous.mistral;
  if (previous.ring === undefined) delete process.env.AI_PROVIDER_KEYS_JSON;
  else process.env.AI_PROVIDER_KEYS_JSON = previous.ring;
});

test("full-notes prompt follows the uploaded school-note sequence and includes a separate assignment", () => {
  const prompt = notesSchema({
    ...brief,
    grade: "Grade 9",
    subject: "Mathematics",
    strand: "Numbers",
    substrand: "Integers",
    substrands: ["Operations on integers"],
    selectedTopics: [{ strand: "Numbers", topic: "Integers", pagesFrom: "", pagesTo: "", subtopics: [{ title: "Operations on integers", pagesFrom: "", pagesTo: "" }] }],
    depth: "full",
  });
  assert.match(prompt, /Follow the uploaded school-note layout/i);
  assert.match(prompt, /STRAND and SUB-STRAND clearly/i);
  assert.match(prompt, /distinct follow-up assignment tasks/i);
  assert.match(prompt, /all 10 labelled teaching blocks/i);
  assert.match(prompt, /at least 4 distinct fully worked examples per sub-strand/i);
  assert.match(prompt, /at least 12 mixed-difficulty practice questions per sub-strand/i);
  assert.match(prompt, /correct units and plain readable notation/i);
  assert.doesNotMatch(prompt, /exactly 2 distinct worked examples|8 varied practice questions/);
});

test("common prompt builder covers all document kinds without undefined variables", () => {
  for (const kind of ["scheme", "lesson", "notes", "revision", "exam", "cat"] as const) {
    const prompt = buildGenerationPrompt({
      ...brief,
      kind,
      subject: "Mathematics",
      depth: "full",
      selectedTopics: [{ strand: "Numbers", topic: "Numbers", pagesFrom: "", pagesTo: "", subtopics: [{ title: "Integers", pagesFrom: "", pagesTo: "" }] }],
    });
    assert.doesNotMatch(prompt, /\bundefined\b/);
    assert.match(prompt, /FULL DEPTH/);
    assert.match(prompt, /MATHEMATICS FORMAT/);
    assert.match(prompt, /never emit raw LaTeX/i);
  }
});

function completeSummary(label: string) {
  return {
    summary: `${label}: learners read a short passage and explain its main idea.`,
    objectives: ["Identify the main idea in a passage.", "Select details that support the main idea.", "Explain an inference using evidence."],
    vocabulary: [
      { term: "passage", meaning: "a short piece of writing" },
      { term: "main idea", meaning: "the most important point" },
      { term: "detail", meaning: "a fact that supports an idea" },
      { term: "infer", meaning: "work out a meaning from clues" },
    ],
    sections: [
      { heading: "Finding a main idea", paragraphs: ["Read the whole passage once to understand its subject.", "Read again and ask which idea is repeated or explained by most sentences."], examples: ["If three sentences describe a seed growing, plant growth is probably the main idea."] },
      { heading: "Using details", paragraphs: ["A detail gives evidence for a main idea.", "Point to the sentence that supports your answer and explain how it connects."], examples: ["A sentence about roots taking in water supports the idea that plants need water."] },
    ],
    assessment: [
      { question: "What is the main idea?", answerGuide: "State the central message." },
      { question: "Name a supporting detail.", answerGuide: "Quote a relevant sentence." },
      { question: "Explain an inference.", answerGuide: "Link one clue to a reasonable conclusion." },
    ],
    activities: ["Pairs identify repeated ideas in a short passage."],
    homework: ["Read a short passage and write its main idea."],
    tryThis: ["Name the main idea in a short paragraph.", "Underline one supporting detail.", "Explain an inference using one clue."],
    answerKey: ["The answer should name the paragraph's central point.", "Any accurate sentence supporting that point.", "Accept a reasonable inference linked to a clue."],
    remember: ["Read for the whole message.", "Use details as evidence.", "Explain your inference."],
  };
}

function response(label: string) {
  return Response.json({ choices: [{ message: { content: JSON.stringify(completeSummary(label)) } }] });
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env.DISABLE_PUBLIC_RESEARCH = "true";
  delete process.env.MANUS_API_KEY;
  delete process.env.MANUS_API_KEY_2;
  delete process.env.XAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.AI_PROVIDER_KEYS_JSON;
});

test("only the host Manus key writes, even when other provider keys are saved", async () => {
  process.env.MANUS_API_KEY = "host-manus-key";
  const seen: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("x-manus-api-key"), "host-manus-key");
    seen.push(url);
    if (url.endsWith("task.create")) return Response.json({ task_id: "test-task" });
    if (url.includes("task.detail")) return Response.json({ task: { status: "completed" } });
    return Response.json({ messages: [{ type: "structured_output_result", structured_output_result: { success: true, value: { json: JSON.stringify(completeSummary("Manus wrote the chapter")) } } }] });
  };

  const result = await writeCbe(brief, {
    preferred: "manus",
    keys: { manus: ["project-manus-key"], gemini: ["gemini-test-key"], grok: ["pasted-grok-key"] },
    collaborativeReview: true,
  }) as { summary: string; generationProvenance: { label: string } };

  assert.match(result.summary, /^Manus wrote the chapter/);
  assert.match(result.generationProvenance.label, /Written by Manus AI/);
  assert.equal(seen[0], "https://api.manus.ai/v2/task.create");
  assert.equal(seen.length, 3);
});

test("host Manus is retried once after a network transport failure", async () => {
  process.env.MANUS_API_KEY = "host-manus-key";
  let createCalls = 0;
  globalThis.fetch = async (input) => {
    if (String(input).endsWith("task.create")) {
      createCalls += 1;
      if (createCalls === 1) throw new TypeError("fetch failed");
      return Response.json({ task_id: "retry-task" });
    }
    if (String(input).includes("task.detail")) return Response.json({ task: { status: "completed" } });
    return Response.json({ messages: [{ type: "structured_output_result", structured_output_result: { success: true, value: { json: JSON.stringify(completeSummary("Manus retry worked")) } } }] });
  };

  const result = await writeCbe(brief, { preferred: "claude", keys: { claude: ["unused"] }, collaborativeReview: false }) as { summary: string };
  assert.match(result.summary, /^Manus retry worked/);
  assert.equal(createCalls, 2);
});

test("a rate-limited provider cools immediately before the next provider is tried", async () => {
  process.env.MANUS_API_KEY = "host-manus-key";
  let manusCalls = 0;
  let geminiCalls = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("task.create")) {
      manusCalls += 1;
      return new Response("rate limited", { status: 429 });
    }
    if (url.includes("generativelanguage.googleapis.com")) {
      geminiCalls += 1;
      assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "backup-gemini-key");
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(completeSummary("Fallback key finished the chapter")) }] } }] });
    }
    throw new Error(`Unexpected provider request: ${url}`);
  };

  const result = await writeCbe(brief, {
    preferred: "gemini",
    keys: { gemini: ["backup-gemini-key"] },
    collaborativeReview: false,
  }) as { summary: string };

  assert.match(result.summary, /^Fallback key finished the chapter/);
  assert.equal(manusCalls, 1, "a rate-limited key should not be retried repeatedly");
  assert.equal(geminiCalls, 1, "the next configured provider should be attempted immediately");
});

test("a saved provider key writes when the site Manus key is missing", async () => {
  const seen: string[] = [];
  globalThis.fetch = async (input, init) => {
    seen.push(new Headers(init?.headers).get("authorization") ?? String(input));
    return response("Backup writer finished the chapter");
  };
  const result = await writeCbe(brief, { preferred: "groq", keys: { groq: ["backup-groq-key"] }, collaborativeReview: false }) as { summary: string; generationProvenance: { label: string } };
  assert.match(result.summary, /^Backup writer finished the chapter/);
  assert.match(result.generationProvenance.label, /GroqCloud/);
  assert.deepEqual(seen, ["Bearer backup-groq-key"]);
});

test("site provider key ring supplies a host-configured key", async () => {
  process.env.AI_PROVIDER_KEYS_JSON = JSON.stringify({ groq: ["site-groq-key"], unsupported: ["ignored-key"] });
  const seen: string[] = [];
  globalThis.fetch = async (_input, init) => {
    seen.push(new Headers(init?.headers).get("authorization") ?? "");
    return response("Site-configured provider wrote the chapter");
  };
  const result = await writeCbe(brief, { preferred: "groq", keys: {}, collaborativeReview: false }) as { summary: string; generationProvenance: { label: string } };
  assert.match(result.summary, /^Site-configured provider wrote the chapter/);
  assert.match(result.generationProvenance.label, /GroqCloud/);
  assert.deepEqual(seen, ["Bearer site-groq-key"]);
});

test("writer tries every host and saved provider key beyond the old sixteen-attempt cap", async () => {
  const hostKeys = Array.from({ length: 12 }, (_, index) => `host-groq-key-${index + 1}`);
  const savedKeys = Array.from({ length: 6 }, (_, index) => `saved-groq-key-${index + 1}`);
  process.env.AI_PROVIDER_KEYS_JSON = JSON.stringify({ groq: hostKeys });
  const seen: string[] = [];
  globalThis.fetch = async (_input, init) => {
    const key = new Headers(init?.headers).get("authorization") ?? "";
    seen.push(key);
    if (seen.length < 18) return new Response("unauthorized", { status: 401 });
    return response("Last configured key wrote the chapter");
  };

  const result = await writeCbe(brief, {
    preferred: "groq",
    keys: { groq: savedKeys },
    collaborativeReview: false,
  }) as { summary: string };

  assert.match(result.summary, /^Last configured key/);
  assert.equal(seen.length, 18);
  assert.equal(seen[0], "Bearer host-groq-key-1");
  assert.equal(seen[11], "Bearer host-groq-key-12");
  assert.equal(seen[12], "Bearer saved-groq-key-1");
  assert.equal(seen[17], "Bearer saved-groq-key-6");
});

test("a failed site Manus key skips legacy Grok keys and falls through to a saved provider", async () => {
  process.env.MANUS_API_KEY = "host-manus-key";
  process.env.MANUS_API_KEY_2 = "second-host-manus-key";
  const seen: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (url.endsWith("task.create")) {
      seen.push(`Manus ${headers.get("x-manus-api-key") ?? ""}`);
      return new Response("unauthorized", { status: 401 });
    }
    if (url.includes("generativelanguage.googleapis.com")) {
      seen.push(`Gemini ${headers.get("x-goog-api-key") ?? ""}`);
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(completeSummary("Backup writer finished the chapter")) }] } }] });
    }
    throw new Error(`Unexpected provider request: ${url}`);
  };
  const result = await writeCbe(brief, { preferred: "groq", keys: { grok: ["legacy-grok-key"], gemini: ["backup-gemini-key"] }, collaborativeReview: false }) as { summary: string };
  assert.match(result.summary, /^Backup writer finished the chapter/);
  assert.deepEqual(seen, ["Manus second-host-manus-key", "Gemini backup-gemini-key"]);
});

test("API-key probe sends one minimal JSON request and returns latency, not the key", async () => {
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /generativelanguage\.googleapis\.com/);
    assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "probe-gemini-key-123");
    const body = JSON.parse(String(init?.body));
    assert.match(body.contents[0].parts[0].text, /ok.:true/i);
    assert.ok(body.contents[0].parts[0].text.length < 250, "the probe should stay much smaller than a curriculum-writing request");
    return Response.json({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] });
  };
  const result = await probeAiProviderKey("gemini", "probe-gemini-key-123");
  assert.equal(typeof result.latencyMs, "number");
  assert.equal(result.model, "gemini-2.5-flash");
  assert.equal("key" in result, false);
});

test("API-key probe checks exactly the configured Gemini model", async () => {
  const previousModel = process.env.GEMINI_MODEL;
  process.env.GEMINI_MODEL = "owner-selected-gemini-model";
  let calls = 0;
  globalThis.fetch = async (input) => {
    calls += 1;
    assert.match(String(input), /owner-selected-gemini-model/);
    return new Response("model not found", { status: 404 });
  };
  try {
    await assert.rejects(probeAiProviderKey("gemini", "probe-gemini-key-123"));
    assert.equal(calls, 1, "health checks must not hide an invalid configured model by silently switching models");
  } finally {
    if (previousModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = previousModel;
  }
});

test("API-key probe reports rejected credentials without including key material", async () => {
  globalThis.fetch = async () => new Response("unauthorized", { status: 401 });
  await assert.rejects(probeAiProviderKey("gemini", "do-not-echo-this-key"), (error: unknown) => {
    assert.match(error instanceof Error ? error.message : "", /401/);
    assert.doesNotMatch(error instanceof Error ? error.message : "", /do-not-echo-this-key/);
    return true;
  });
});

test("Cohere health uses its v2 chat endpoint and configured model", async () => {
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.cohere.com/v2/chat");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer probe-cohere-key-123");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "command-a-03-2025");
    assert.equal(body.messages[1].role, "user");
    return Response.json({ message: { content: [{ type: "text", text: '{"ok":true}' }] } });
  };
  const result = await probeAiProviderKey("cohere", "probe-cohere-key-123");
  assert.equal(result.model, "command-a-03-2025");
});

test("keyless Ollama probe uses the configured server endpoint without an empty bearer token", async () => {
  const previousUrl = process.env.OLLAMA_BASE_URL;
  const previousModel = process.env.OLLAMA_MODEL;
  process.env.OLLAMA_BASE_URL = "http://ollama.internal:11434";
  process.env.OLLAMA_MODEL = "llama3.3";
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "http://ollama.internal:11434/api/chat");
    assert.equal(new Headers(init?.headers).has("authorization"), false);
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "llama3.3");
    assert.equal(body.stream, false);
    return Response.json({ message: { content: '{"ok":true}' } });
  };
  try {
    const result = await probeAiProviderKey("ollama", "ollama-local");
    assert.equal(result.model, "llama3.3");
  } finally {
    if (previousUrl === undefined) delete process.env.OLLAMA_BASE_URL;
    else process.env.OLLAMA_BASE_URL = previousUrl;
    if (previousModel === undefined) delete process.env.OLLAMA_MODEL;
    else process.env.OLLAMA_MODEL = previousModel;
  }
});
