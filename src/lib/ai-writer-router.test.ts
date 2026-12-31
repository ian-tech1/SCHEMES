import assert from "node:assert/strict";
import test from "node:test";
import { recordProviderProbe, runWriterWithFailover, writerRouterStatus } from "./ai-writer-router.server.ts";

test("failover: quota slot cooled, next provider writes", async () => {
  const result = await runWriterWithFailover({
    ring: { "quota-provider": ["k1"], "backup-provider": ["k2"] }, preferred: "quota-provider",
    attempt: async (slot) => { if (slot.provider === "quota-provider") throw new Error("429 quota"); return "document"; },
    localFallback: () => "local outline",
  });
  assert.equal(result.source, "ai"); assert.equal(result.provider, "backup-provider");
  assert.deepEqual(result.failureKinds, ["quota"]);
});
test("rate-limited slots cool immediately and healthy backups are tried once", async () => {
  const calls: string[] = [];
  const result = await runWriterWithFailover({
    ring: { manus: ["manus-test-key"], gemini: ["gemini-test-key"], groq: ["groq-test-key"] },
    preferred: "manus",
    attempt: async (slot) => {
      calls.push(slot.provider);
      if (slot.provider !== "groq") throw new Error("HTTP 429 rate limit");
      return "quality checked document";
    },
    localFallback: () => "draft",
  });
  assert.deepEqual(calls, ["manus", "gemini", "groq"]);
  assert.equal(result.provider, "groq");
  assert.equal(result.source, "ai");
  const laterCalls: string[] = [];
  const later = await runWriterWithFailover({
    ring: { manus: ["manus-test-key"], gemini: ["gemini-test-key"], groq: ["groq-test-key"] },
    preferred: "manus",
    attempt: async (slot) => { laterCalls.push(slot.provider); return "document"; },
    localFallback: () => "draft",
  });
  assert.deepEqual(laterCalls, ["groq"]);
  assert.equal(later.provider, "groq");
});
test("budget exhausted / no providers -> local fallback, never empty", async () => {
  const none = await runWriterWithFailover({ ring: {}, attempt: async () => "x", localFallback: () => "local outline" });
  assert.equal(none.source, "local"); assert.equal(none.text, "local outline");
  const capped = await runWriterWithFailover({
    ring: { a: ["1"], b: ["2"], c: ["3"] },
    attempt: async () => { throw new Error("fetch failed"); },
    localFallback: () => "local outline",
    budget: { maxAttempts: 2, maxTotalMs: 90_000, perAttemptMs: 45_000 },
  });
  assert.equal(capped.attempts, 2); assert.equal(capped.source, "local");
});
test("status exposes counts only", () => {
  const status = writerRouterStatus({ GEMINI_API_KEY: "secret-value" });
  assert.equal(status.configuredProviders, 1);
  assert.ok(!JSON.stringify(status).includes("secret-value"));
  const ollama = writerRouterStatus({ OLLAMA_BASE_URL: "http://ollama.internal:11434" });
  assert.equal(ollama.configuredProviders, 1);
  assert.equal(ollama.configuredSlots, 1);
});

test("known invalid keys are skipped until a later successful health probe", async () => {
  recordProviderProbe("health-provider", "invalid-health-key", "401 invalid api key");
  const calls: string[] = [];
  const skipped = await runWriterWithFailover({
    ring: { "health-provider": ["invalid-health-key"], "working-provider": ["healthy-key"] },
    preferred: "health-provider",
    attempt: async (slot) => { calls.push(slot.provider); return "document"; },
    localFallback: () => "draft",
  });
  assert.deepEqual(calls, ["working-provider"]);
  assert.equal(skipped.provider, "working-provider");

  recordProviderProbe("health-provider", "invalid-health-key");
  const retested = await runWriterWithFailover({
    ring: { "health-provider": ["invalid-health-key"] },
    preferred: "health-provider",
    attempt: async (slot) => { calls.push(slot.provider); return "document"; },
    localFallback: () => "draft",
  });
  assert.equal(retested.provider, "health-provider");
});
