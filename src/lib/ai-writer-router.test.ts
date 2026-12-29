import assert from "node:assert/strict";
import test from "node:test";
import { runWriterWithFailover, writerRouterStatus } from "./ai-writer-router.server.ts";

test("failover: quota slot cooled, next provider writes", async () => {
  const result = await runWriterWithFailover({
    ring: { gemini: ["k1"], groq: ["k2"] }, preferred: "gemini",
    attempt: async (slot) => { if (slot.provider === "gemini") throw new Error("429 quota"); return "document"; },
    localFallback: () => "local outline",
  });
  assert.equal(result.source, "ai"); assert.equal(result.provider, "groq");
  assert.deepEqual(result.failureKinds, ["quota"]);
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
});
