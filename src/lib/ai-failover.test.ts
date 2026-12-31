import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attemptTimeout,
  classifyAiFailure,
  failoverSummary,
  orderSlots,
  recordFailure,
  recordSuccess,
  shouldUseLocalFallback,
  type ProviderSlot,
  type SlotHealth,
} from "./ai-failover.ts";
import { hostEnvKeyRing, mergeKeyRings, providerEnvStatus, AI_PROVIDER_ENV_NAMES } from "./ai-provider-env.ts";
import { diagnoseGoogleOAuth, googleCallbackUrl } from "./auth/google-oauth.ts";

const slot = (provider: string, keyIndex = 0): ProviderSlot => ({ provider, keyIndex, source: "host-env" });

test("more than 20 provider slots are registered", () => {
  assert.ok(Object.keys(AI_PROVIDER_ENV_NAMES).length >= 21);
});

test("individual Vercel variables are read, comma lists split, dupes removed", () => {
  const ring = hostEnvKeyRing({
    GEMINI_API_KEY: " key-a , key-b ,key-a ",
    GROQ_API_KEY: "key-c",
    MANUS_API_KEY: "",
  });
  assert.deepEqual(ring.gemini, ["key-a", "key-b"]);
  assert.deepEqual(ring.groq, ["key-c"]);
  assert.equal(ring.manus, undefined);
});

test("mergeKeyRings dedupes across env, JSON and saved rings", () => {
  const merged = mergeKeyRings({ gemini: ["a"] }, { gemini: ["a", "b"] }, { groq: ["c"] });
  assert.deepEqual(merged, { gemini: ["a", "b"], groq: ["c"] });
});

test("env status exposes names/counts only and flags Cloudflare account id", () => {
  const status = providerEnvStatus({ CLOUDFLARE_API_TOKEN: "secret-value" });
  const cf = status.find((s) => s.provider === "cloudflare")!;
  assert.equal(cf.configured, true);
  assert.deepEqual(cf.missingExtra, ["CLOUDFLARE_ACCOUNT_ID"]);
  assert.ok(!JSON.stringify(status).includes("secret-value"));
});

test("deployment health inventory includes free-tier providers and keyless Ollama endpoint", () => {
  const status = providerEnvStatus({
    GEMINI_API_KEY: "gemini-secret",
    MISTRAL_API_KEY: "mistral-secret",
    OLLAMA_BASE_URL: "http://ollama.internal:11434",
  });
  assert.equal(status.find((item) => item.provider === "gemini")?.keyCount, 1);
  assert.equal(status.find((item) => item.provider === "mistral")?.keyCount, 1);
  assert.equal(status.find((item) => item.provider === "ollama")?.configured, true);
  assert.equal(status.find((item) => item.provider === "ollama")?.keyCount, 1);
  assert.doesNotMatch(JSON.stringify(status), /gemini-secret|mistral-secret/);
});

test("failure classification drives cooldowns", () => {
  assert.equal(classifyAiFailure("HTTP 429 quota exceeded"), "quota");
  assert.equal(classifyAiFailure("401 invalid api key"), "auth");
  assert.equal(classifyAiFailure("model not found"), "model");
  assert.equal(classifyAiFailure("request timeout"), "timeout");
  assert.equal(classifyAiFailure("fetch failed ECONNRESET"), "transient");
});

test("quota slot is cooled and skipped, success clears health", () => {
  const health = new Map<string, SlotHealth>();
  const slots = [slot("gemini"), slot("groq")];
  recordFailure(health, slots[0], "429 rate limit", 1_000);
  assert.deepEqual(orderSlots(slots, health, { now: 2_000 }).map((s) => s.provider), ["groq"]);
  assert.equal(orderSlots(slots, health, { now: 2_000, includeCooled: true }).length, 2);
  recordSuccess(health, slots[0]);
  assert.equal(orderSlots(slots, health, { now: 2_000 }).length, 2);
});

test("preferred first, tail rotates, budget caps attempts then local fallback", () => {
  const health = new Map<string, SlotHealth>();
  const slots = [slot("groq"), slot("manus"), slot("gemini"), slot("mistral")];
  const ordered = orderSlots(slots, health, { preferred: "manus", rotation: 1 });
  assert.equal(ordered[0].provider, "manus");
  assert.notEqual(ordered[1].provider, "groq");
  assert.equal(shouldUseLocalFallback(48, 0), true);
  assert.equal(shouldUseLocalFallback(1, 91_000), true);
  assert.equal(shouldUseLocalFallback(1, 1_000), false);
  assert.equal(attemptTimeout({ maxAttempts: 6, maxTotalMs: 90_000, perAttemptMs: 45_000 }, 80_000), 10_000);
});

test("summary counts slots without key material", () => {
  const health = new Map<string, SlotHealth>();
  const summary = failoverSummary([slot("gemini"), slot("groq")], health, 0);
  assert.deepEqual(summary, { configuredSlots: 2, readySlots: 2, cooledSlots: 0, providers: ["gemini", "groq"] });
});

test("google oauth diagnosis: missing vars, real callback, teacher-safe text", () => {
  const missing = diagnoseGoogleOAuth({}, "https://schemes-amber.vercel.app/");
  assert.equal(missing.configured, false);
  assert.deepEqual(missing.missing, ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]);
  assert.equal(missing.callbackUrl, "https://schemes-amber.vercel.app/api/auth/callback/google");
  assert.ok(!missing.teacherMessage.includes("GOOGLE_CLIENT"));
  assert.ok(!missing.teacherMessage.includes("YOUR_DOMAIN"));
  const ok = diagnoseGoogleOAuth(
    { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
    "https://schemes.iantech1.eu.cc",
  );
  assert.equal(ok.configured, true);
  assert.equal(googleCallbackUrl("https://x.example/"), "https://x.example/api/auth/callback/google");
  assert.ok(!JSON.stringify(ok).includes("secret"));
});
