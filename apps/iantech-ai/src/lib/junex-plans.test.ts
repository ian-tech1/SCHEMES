import { describe, expect, it } from "vitest";
import {
  JUNEX_DEFAULT_PLAN,
  JUNEX_PLANS,
  evaluateJunexQuota,
  formatDailyLimit,
  formatJunexPrice,
  formatRateLimit,
  getJunexPlan,
  isJunexPlanSlug,
  isJunexUpgrade,
  junexPlanRank,
} from "@/lib/junex-plans";

describe("Junex plan catalogue", () => {
  it("has exactly Free, Pro and Enterprise in order", () => {
    expect(JUNEX_PLANS.map((plan) => plan.slug)).toEqual(["free", "pro", "enterprise"]);
    expect(JUNEX_DEFAULT_PLAN.slug).toBe("free");
    expect(JUNEX_PLANS.filter((plan) => plan.highlighted).map((plan) => plan.slug)).toEqual(["pro"]);
  });

  it("prices Free at KES 0, Pro at KES 350 and Enterprise at KES 1,500 per month", () => {
    expect(getJunexPlan("free")).toMatchObject({ priceKesPerMonth: 0, priceKesCentsPerMonth: 0 });
    expect(getJunexPlan("pro")).toMatchObject({ priceKesPerMonth: 350, priceKesCentsPerMonth: 35_000 });
    expect(getJunexPlan("enterprise")).toMatchObject({
      priceKesPerMonth: 1_500,
      priceKesCentsPerMonth: 150_000,
    });
    for (const plan of JUNEX_PLANS) {
      expect(plan.currency).toBe("KES");
      expect(plan.priceKesCentsPerMonth).toBe(plan.priceKesPerMonth * 100);
    }
  });

  it("gives Free 50/day, Pro 10,000/day and Enterprise unlimited", () => {
    expect(getJunexPlan("free")?.requestsPerDay).toBe(50);
    expect(getJunexPlan("pro")?.requestsPerDay).toBe(10_000);
    expect(getJunexPlan("enterprise")?.requestsPerDay).toBeNull();
  });

  it("defines a per-minute rate limit for Free and Pro, none for Enterprise", () => {
    expect(getJunexPlan("free")?.requestsPerMinute).toBe(5);
    expect(getJunexPlan("pro")?.requestsPerMinute).toBe(60);
    expect(getJunexPlan("enterprise")?.requestsPerMinute).toBeNull();
    // Rate limits must never make the daily allowance unreachable in a day.
    for (const plan of JUNEX_PLANS) {
      if (plan.requestsPerDay !== null && plan.requestsPerMinute !== null) {
        expect(plan.requestsPerMinute * 60 * 24).toBeGreaterThanOrEqual(plan.requestsPerDay);
      }
    }
  });

  it("looks plans up tolerantly and rejects unknown slugs", () => {
    expect(getJunexPlan(" PRO ")?.slug).toBe("pro");
    expect(getJunexPlan("scale")).toBeNull();
    expect(getJunexPlan("")).toBeNull();
    expect(getJunexPlan(null)).toBeNull();
    expect(isJunexPlanSlug("enterprise")).toBe(true);
    expect(isJunexPlanSlug("gold")).toBe(false);
    expect(isJunexPlanSlug(42)).toBe(false);
  });

  it("formats prices and limits for display", () => {
    expect(formatJunexPrice(getJunexPlan("free")!)).toBe("KES 0");
    expect(formatJunexPrice(getJunexPlan("pro")!)).toBe("KES 350");
    expect(formatJunexPrice(getJunexPlan("enterprise")!)).toBe("KES 1,500");
    expect(formatDailyLimit(getJunexPlan("free")!)).toBe("50 requests/day");
    expect(formatDailyLimit(getJunexPlan("pro")!)).toBe("10,000 requests/day");
    expect(formatDailyLimit(getJunexPlan("enterprise")!)).toBe("Unlimited requests/day");
    expect(formatRateLimit(getJunexPlan("free")!)).toBe("5 requests/minute");
    expect(formatRateLimit(getJunexPlan("enterprise")!)).toBe("No per-minute cap");
  });
});

describe("evaluateJunexQuota", () => {
  it("allows requests within the Free daily limit and reports what remains", () => {
    expect(evaluateJunexQuota("free", { requestsToday: 0 })).toMatchObject({
      allowed: true, reason: null, dailyLimit: 50, remainingToday: 50, retryAfterSeconds: null,
    });
    expect(evaluateJunexQuota("free", { requestsToday: 49 }).allowed).toBe(true);
    expect(evaluateJunexQuota("free", { requestsToday: 49 }).remainingToday).toBe(1);
  });

  it("refuses the 51st Free request and the 10,001st Pro request", () => {
    expect(evaluateJunexQuota("free", { requestsToday: 50 })).toMatchObject({
      allowed: false, reason: "daily_limit", remainingToday: 0,
    });
    expect(evaluateJunexQuota("pro", { requestsToday: 9_999 }).allowed).toBe(true);
    expect(evaluateJunexQuota("pro", { requestsToday: 10_000 })).toMatchObject({
      allowed: false, reason: "daily_limit",
    });
  });

  it("never refuses Enterprise on volume", () => {
    const decision = evaluateJunexQuota("enterprise", {
      requestsToday: 5_000_000,
      requestsLastMinute: 100_000,
    });
    expect(decision).toMatchObject({
      allowed: true, reason: null, dailyLimit: null, remainingToday: null, requestsPerMinute: null,
    });
  });

  it("enforces the per-minute rate limit before the daily limit is reached", () => {
    expect(evaluateJunexQuota("free", { requestsToday: 10, requestsLastMinute: 5 })).toMatchObject({
      allowed: false, reason: "rate_limit", retryAfterSeconds: 60,
    });
    expect(evaluateJunexQuota("pro", { requestsToday: 10, requestsLastMinute: 59 }).allowed).toBe(true);
    expect(evaluateJunexQuota("pro", { requestsToday: 10, requestsLastMinute: 60 }).allowed).toBe(false);
  });

  it("clamps negative and fractional counters instead of trusting them", () => {
    expect(evaluateJunexQuota("free", { requestsToday: -5 }).remainingToday).toBe(50);
    expect(evaluateJunexQuota("free", { requestsToday: 49.9 }).allowed).toBe(true);
  });

  it("throws on an unknown plan rather than silently allowing traffic", () => {
    expect(() => evaluateJunexQuota("gold", { requestsToday: 0 })).toThrow(/Unknown Junex plan/);
  });
});

describe("plan ordering", () => {
  it("ranks free < pro < enterprise and detects upgrades only", () => {
    expect(junexPlanRank("free")).toBeLessThan(junexPlanRank("pro"));
    expect(junexPlanRank("pro")).toBeLessThan(junexPlanRank("enterprise"));
    expect(junexPlanRank("unknown")).toBe(0);
    expect(isJunexUpgrade("free", "pro")).toBe(true);
    expect(isJunexUpgrade("pro", "enterprise")).toBe(true);
    expect(isJunexUpgrade("pro", "pro")).toBe(false);
    expect(isJunexUpgrade("enterprise", "free")).toBe(false);
    expect(isJunexUpgrade("unknown", "pro")).toBe(false);
  });
});
