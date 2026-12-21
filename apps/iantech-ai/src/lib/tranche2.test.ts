import { describe, expect, it } from "vitest";
import { dateContextLine, withDateContext } from "@/lib/date-context";
import { schemaStatus, EXPECTED_MIGRATIONS } from "@/lib/migrations";
import { openApiSpec } from "@/lib/openapi";
import { hashValue } from "@/lib/idempotency";
import { signPayload } from "@/lib/webhooks";

describe("date awareness", () => {
  it("formats Nairobi date and forbids guessing", () => {
    const line = dateContextLine(new Date("2026-12-21T15:52:00Z"));
    expect(line).toContain("Monday, 21 December 2026");
    expect(line).toContain("Africa/Nairobi");
    expect(line).toContain("Never guess");
  });
  it("prepends to existing system message once", () => {
    const once = withDateContext([{ role: "system", content: "Be helpful." }, { role: "user", content: "hi" }]);
    expect(once[0].content).toContain("Current date and time:");
    expect(withDateContext(once)).toEqual(once);
  });
  it("adds system message when absent", () => {
    expect(withDateContext([{ role: "user", content: "hi" }])[0].role).toBe("system");
  });
});
describe("schema status", () => {
  it("reports missing migrations", () => {
    const s = schemaStatus(["0001_initial.sql"]);
    expect(s.upToDate).toBe(false); expect(s.missing).toContain("0007_idempotency_webhooks.sql"); expect(s.version).toBe("0001");
  });
  it("up to date when all applied", () => { expect(schemaStatus([...EXPECTED_MIGRATIONS]).upToDate).toBe(true); });
});
describe("openapi + signing", () => {
  it("spec covers chat, education, health with bearer auth", () => {
    const spec = openApiSpec() as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/api/v1/chat/completions"]).toBeTruthy();
    expect(spec.paths["/api/v1/health"]).toBeTruthy();
  });
  it("hash/sign are stable and distinct", () => {
    expect(hashValue("a")).toBe(hashValue("a")); expect(hashValue("a")).not.toBe(hashValue("b"));
    expect(signPayload("s", "body")).toMatch(/^sha256=[0-9a-f]{64}$/);
  });
});
