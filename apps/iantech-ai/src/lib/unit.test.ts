import { describe, expect, it } from "vitest";
import { mergeConversationHistory } from "@/lib/conversation";
import { isCrossSiteRequest } from "@/lib/http";
import { GenerationInputSchema } from "@/lib/generation";
import { estimateTokenReservation } from "@/lib/api-auth";
import { estimateCostUsd } from "@/lib/usage";

describe("conversation history merge", () => {
  const stored = [{ role: "user" as const, content: "Hi" }, { role: "assistant" as const, content: "Hello" }];
  it("append-style: only new message stored, model sees history", () => {
    const merged = mergeConversationHistory(stored, [{ role: "user", content: "More" }]);
    expect(merged.newMessages).toEqual([{ role: "user", content: "More" }]);
    expect(merged.providerMessages).toHaveLength(3);
  });
  it("full-history resend: suffix only, no duplicates", () => {
    const incoming = [...stored, { role: "user" as const, content: "More" }];
    const merged = mergeConversationHistory(stored, incoming);
    expect(merged.newMessages).toEqual([{ role: "user", content: "More" }]);
    expect(merged.providerMessages).toEqual(incoming);
  });
  it("new conversation: everything is new", () => {
    const merged = mergeConversationHistory([], stored);
    expect(merged.newMessages).toEqual(stored);
  });
});

describe("CSRF origin guard", () => {
  it("allows same-origin and headerless requests", () => {
    expect(isCrossSiteRequest(new Request("https://app.example/api/admin/keys", { method: "POST", headers: { origin: "https://app.example" } }))).toBe(false);
    expect(isCrossSiteRequest(new Request("https://app.example/api/admin/keys", { method: "POST" }))).toBe(false);
  });
  it("blocks cross-site origin and sec-fetch-site", () => {
    expect(isCrossSiteRequest(new Request("https://app.example/api/admin/keys", { method: "POST", headers: { origin: "https://evil.example" } }))).toBe(true);
    expect(isCrossSiteRequest(new Request("https://app.example/api/admin/keys", { method: "POST", headers: { "sec-fetch-site": "cross-site" } }))).toBe(true);
  });
});

describe("generation input", () => {
  it("language is optional so profile language can apply", () => {
    expect(GenerationInputSchema.parse({ type: "notes" }).language).toBeUndefined();
  });
  it("maxTokens bounded", () => {
    expect(GenerationInputSchema.parse({ type: "scheme", maxTokens: 8192 }).maxTokens).toBe(8192);
    expect(() => GenerationInputSchema.parse({ type: "scheme", maxTokens: 99999 })).toThrow();
  });
});

describe("quota/cost helpers", () => {
  it("reservation includes completion budget", () => {
    expect(estimateTokenReservation("hello", 100)).toBeGreaterThan(100);
  });
  it("cost estimate positive and model-aware", () => {
    expect(estimateCostUsd("gpt-4o", 1_000_000, 0)).toBe(2.5);
    expect(estimateCostUsd("unknown", 0, 0)).toBe(0);
  });
});
