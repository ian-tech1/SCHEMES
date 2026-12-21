import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  clientIpFromRequest, ipMatchesRule, isIpAllowed, isModelAllowed, isProviderAllowed,
  normalizeIpRule, rateLimitDecision, slugifyApplication, validateIpAllowlist, validateKeyPolicy,
} from "@/lib/key-service";
import {
  buildInvoice, computeOverage, DEFAULT_PLANS, effectiveLimits,
  subscriptionGrantsQuota, validatePlanPatch,
} from "@/lib/billing/plans";
import {
  createStripeCheckoutSession, maskPhone, mpesaStkPassword, mpesaStkPush, mpesaTimestamp,
  normalizeMpesaPhone, parseMpesaCallback, parseStripeEvent, PaymentNotConfiguredError,
  paymentReadiness, stripeCheckoutForm, verifyStripeSignature,
} from "@/lib/billing/payments";
import { clampDays, usageEventsToCsv } from "@/lib/usage";

describe("IP allowlist policy", () => {
  it("validates and normalizes entries", () => {
    expect(normalizeIpRule("203.0.113.10")).toBe("203.0.113.10");
    expect(normalizeIpRule("198.51.100.0/24")).toBe("198.51.100.0/24");
    expect(normalizeIpRule("2001:db8::/32")).toBe("2001:db8::/32");
    expect(normalizeIpRule("999.1.1.1")).toBeNull();
    expect(normalizeIpRule("10.0.0.0/33")).toBeNull();
    expect(normalizeIpRule("not-an-ip")).toBeNull();
    expect(validateIpAllowlist(["1.2.3.4", "1.2.3.4"])).toEqual(["1.2.3.4"]);
    expect(() => validateIpAllowlist(["bogus"])).toThrow(/Invalid IP allowlist/);
  });

  it("matches exact IPs and CIDR ranges (v4 and v6)", () => {
    expect(ipMatchesRule("203.0.113.10", "203.0.113.10")).toBe(true);
    expect(ipMatchesRule("203.0.113.11", "203.0.113.10")).toBe(false);
    expect(ipMatchesRule("198.51.100.77", "198.51.100.0/24")).toBe(true);
    expect(ipMatchesRule("198.51.101.77", "198.51.100.0/24")).toBe(false);
    expect(ipMatchesRule("10.20.30.40", "0.0.0.0/0")).toBe(true);
    expect(ipMatchesRule("2001:db8:abcd::1", "2001:db8::/32")).toBe(true);
    expect(ipMatchesRule("2001:db9::1", "2001:db8::/32")).toBe(false);
    expect(ipMatchesRule("::1", "::1/128")).toBe(true);
    // IPv4-mapped IPv6 client matches an IPv4 rule.
    expect(ipMatchesRule("::ffff:203.0.113.10", "203.0.113.0/24")).toBe(true);
    // Family mismatch never matches.
    expect(ipMatchesRule("203.0.113.10", "2001:db8::/32")).toBe(false);
  });

  it("empty allowlist allows anyone; non-empty denies unknown IPs", () => {
    expect(isIpAllowed(null, [])).toBe(true);
    expect(isIpAllowed("1.2.3.4", [])).toBe(true);
    expect(isIpAllowed(null, ["1.2.3.4"])).toBe(false);
    expect(isIpAllowed("5.6.7.8", ["1.2.3.4"])).toBe(false);
  });

  it("reads the client IP from proxy headers", () => {
    const request = new Request("https://app.example/api/v1/models", {
      headers: { "x-forwarded-for": "203.0.113.10, 70.41.3.18" },
    });
    expect(clientIpFromRequest(request)).toBe("203.0.113.10");
    expect(clientIpFromRequest(new Request("https://app.example/"))).toBeNull();
  });
});

describe("model/provider restrictions", () => {
  it("empty list allows any model; exact and prefix rules apply", () => {
    expect(isModelAllowed("anything", [])).toBe(true);
    expect(isModelAllowed("gpt-4o", ["gpt-4o"])).toBe(true);
    expect(isModelAllowed("GPT-4O", ["gpt-4o"])).toBe(true);
    expect(isModelAllowed("gpt-4o-mini", ["gpt-4o"])).toBe(false);
    expect(isModelAllowed("gpt-4o-mini", ["gpt-4*"])).toBe(true);
    expect(isModelAllowed("claude-3", ["gpt-4*"])).toBe(false);
    expect(isModelAllowed(null, ["gpt-4o"])).toBe(true); // unknown model: nothing to check
  });
  it("provider restriction is exact and case-insensitive", () => {
    expect(isProviderAllowed("openai-compatible", [])).toBe(true);
    expect(isProviderAllowed("OpenAI-Compatible", ["openai-compatible"])).toBe(true);
    expect(isProviderAllowed("anthropic", ["openai-compatible"])).toBe(false);
  });
});

describe("per-minute rate limit + key policy validation", () => {
  it("allows under the limit and blocks at it", () => {
    expect(rateLimitDecision({ requestsInLastMinute: 0, requestsPerMinute: null }).allowed).toBe(true);
    expect(rateLimitDecision({ requestsInLastMinute: 9, requestsPerMinute: 10 }))
      .toEqual({ allowed: true, remaining: 0, retryAfterSeconds: 0 });
    expect(rateLimitDecision({ requestsInLastMinute: 10, requestsPerMinute: 10 }).allowed).toBe(false);
    expect(rateLimitDecision({ requestsInLastMinute: 25, requestsPerMinute: 10 }).retryAfterSeconds).toBe(60);
  });
  it("validates policy input", () => {
    expect(validateKeyPolicy({ requestsPerMinute: 60, ipAllowlist: ["1.2.3.4"] }))
      .toMatchObject({ requestsPerMinute: 60, ipAllowlist: ["1.2.3.4"] });
    expect(() => validateKeyPolicy({ requestsPerMinute: 0 })).toThrow(/Per-minute/);
    expect(() => validateKeyPolicy({ ipAllowlist: ["nope"] })).toThrow(/Invalid IP/);
  });
  it("slugifies application names", () => {
    expect(slugifyApplication("Schemes CBC App!")).toBe("schemes-cbc-app");
    expect(slugifyApplication("  --Mukuyu-- ")).toBe("mukuyu");
  });
});

describe("billing math", () => {
  const pro = DEFAULT_PLANS.find((plan) => plan.slug === "pro")!;

  it("plan limits tighten but never loosen key quotas", () => {
    const key = { requestsPerDay: 1000, tokensPerMonth: 1_000_000, requestsPerMinute: null };
    expect(effectiveLimits(key, null)).toEqual(key);
    expect(effectiveLimits(key, { requestsPerDay: 200, tokensPerMonth: 200_000, requestsPerMinute: 10 }))
      .toEqual({ requestsPerDay: 200, tokensPerMonth: 200_000, requestsPerMinute: 10 });
    // A bigger plan does not raise a smaller key quota.
    expect(effectiveLimits(key, { requestsPerDay: 50_000, tokensPerMonth: 100_000_000, requestsPerMinute: 600 }))
      .toEqual({ requestsPerDay: 1000, tokensPerMonth: 1_000_000, requestsPerMinute: 600 });
    expect(effectiveLimits(
      { requestsPerDay: 1000, tokensPerMonth: 1_000_000, requestsPerMinute: 5 },
      { requestsPerDay: 200, tokensPerMonth: 200_000, requestsPerMinute: 10 },
    ).requestsPerMinute).toBe(5);
  });

  it("only active/trialing in-period subscriptions grant quota", () => {
    const now = new Date("2026-12-21T00:00:00Z");
    expect(subscriptionGrantsQuota(null, now)).toBe(false);
    expect(subscriptionGrantsQuota({ status: "incomplete" }, now)).toBe(false);
    expect(subscriptionGrantsQuota({ status: "canceled" }, now)).toBe(false);
    expect(subscriptionGrantsQuota({ status: "active", currentPeriodEnd: "2027-01-21T00:00:00Z" }, now)).toBe(true);
    expect(subscriptionGrantsQuota({ status: "active", currentPeriodEnd: "2026-12-01T00:00:00Z" }, now)).toBe(false);
  });

  it("overage: credits absorb before money, cents round up", () => {
    expect(computeOverage({ tokensUsed: 500, includedTokens: 1000, creditTokens: 0, overageUsdCentsPer1kTokens: 1 }))
      .toEqual({ overageTokens: 0, creditsAppliedTokens: 0, billableTokens: 0, amountCents: 0 });
    expect(computeOverage({ tokensUsed: 12_000_000, includedTokens: 10_000_000, creditTokens: 500_000, overageUsdCentsPer1kTokens: 1 }))
      .toEqual({ overageTokens: 2_000_000, creditsAppliedTokens: 500_000, billableTokens: 1_500_000, amountCents: 1500 });
    // 1 billable token at 1c/1k still bills a whole cent.
    expect(computeOverage({ tokensUsed: 1001, includedTokens: 1000, creditTokens: 0, overageUsdCentsPer1kTokens: 1 }).amountCents).toBe(1);
    // Credits beyond overage are not consumed.
    expect(computeOverage({ tokensUsed: 1500, includedTokens: 1000, creditTokens: 999_999, overageUsdCentsPer1kTokens: 5 }))
      .toMatchObject({ creditsAppliedTokens: 500, billableTokens: 0, amountCents: 0 });
  });

  it("builds an invoice from plan fee + real overage", () => {
    const built = buildInvoice({
      plan: pro, currency: "USD", tokensUsed: 11_000_000, requestsUsed: 4000,
      creditTokens: 0, periodLabel: "2026-12-01 to 2026-12-21",
    });
    expect(built.lineItems).toHaveLength(2);
    expect(built.lineItems[0].amountCents).toBe(1900);
    expect(built.overage.amountCents).toBe(1000); // 1M tokens over at 1c/1k
    expect(built.totalCents).toBe(2900);

    const kes = buildInvoice({
      plan: pro, currency: "KES", tokensUsed: 11_000_000, requestsUsed: 4000,
      creditTokens: 0, periodLabel: "2026-12",
    });
    // No invented FX conversion: KES invoice carries the KES plan fee only.
    expect(kes.totalCents).toBe(250_000);
    expect(kes.overage.amountCents).toBe(0);
  });

  it("validates admin plan edits", () => {
    expect(validatePlanPatch({ monthlyPriceUsdCents: 2500 })).toBeNull();
    expect(validatePlanPatch({ monthlyPriceUsdCents: -1 })).toMatch(/monthlyPriceUsdCents/);
    expect(validatePlanPatch({ requestsPerMinute: null })).toBeNull();
    expect(validatePlanPatch({ requestsPerMinute: 0 })).toMatch(/requestsPerMinute/);
  });
});

describe("payment readiness (env names only)", () => {
  it("reports missing names and never pretends to be configured", () => {
    const none = paymentReadiness({});
    expect(none.stripe.configured).toBe(false);
    expect(none.stripe.missing).toEqual(["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]);
    expect(none.mpesa.configured).toBe(false);
    expect(none.mpesa.missing).toContain("MPESA_PASSKEY");

    const ready = paymentReadiness({
      STRIPE_SECRET_KEY: "x", STRIPE_WEBHOOK_SECRET: "y",
      MPESA_CONSUMER_KEY: "a", MPESA_CONSUMER_SECRET: "b", MPESA_SHORTCODE: "123456",
      MPESA_PASSKEY: "c", MPESA_CALLBACK_URL: "https://example.test/cb",
    });
    expect(ready.stripe.configured).toBe(true);
    expect(ready.mpesa.configured).toBe(true);
  });

  it("checkout helpers throw a 503-style error when unconfigured", async () => {
    await expect(createStripeCheckoutSession(
      { amountCents: 100, currency: "USD", description: "x", successUrl: "https://e.test/ok", cancelUrl: "https://e.test/no", metadata: {} },
      vi.fn() as unknown as typeof fetch,
      {},
    )).rejects.toBeInstanceOf(PaymentNotConfiguredError);

    await expect(mpesaStkPush(
      { phone: "0712345678", amountKes: 100, accountReference: "INV-1", description: "test" },
      vi.fn() as unknown as typeof fetch,
      {},
    )).rejects.toBeInstanceOf(PaymentNotConfiguredError);
  });
});

describe("Stripe webhook signature verification", () => {
  const secret = "whsec_test_secret";
  const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
  const now = 1_800_000_000;
  const sign = (timestamp: number, body = payload, key = secret) =>
    `t=${timestamp},v1=${createHmac("sha256", key).update(`${timestamp}.${body}`).digest("hex")}`;

  it("accepts a valid signature", () => {
    expect(verifyStripeSignature({ payload, signatureHeader: sign(now), secret, nowSeconds: now })).toBe(true);
  });
  it("rejects tampered payloads, wrong secrets and stale timestamps", () => {
    expect(verifyStripeSignature({ payload: `${payload} `, signatureHeader: sign(now), secret, nowSeconds: now })).toBe(false);
    expect(verifyStripeSignature({ payload, signatureHeader: sign(now, payload, "other"), secret, nowSeconds: now })).toBe(false);
    expect(verifyStripeSignature({ payload, signatureHeader: sign(now - 3600), secret, nowSeconds: now })).toBe(false);
    expect(verifyStripeSignature({ payload, signatureHeader: null, secret, nowSeconds: now })).toBe(false);
    expect(verifyStripeSignature({ payload, signatureHeader: "garbage", secret, nowSeconds: now })).toBe(false);
  });
  it("accepts any of several v1 signatures (key rotation)", () => {
    const good = createHmac("sha256", secret).update(`${now}.${payload}`).digest("hex");
    const header = `t=${now},v1=${"0".repeat(64)},v1=${good}`;
    expect(verifyStripeSignature({ payload, signatureHeader: header, secret, nowSeconds: now })).toBe(true);
  });

  it("parses checkout and payment events", () => {
    const parsed = parseStripeEvent({
      type: "checkout.session.completed",
      data: { object: { id: "cs_1", payment_intent: "pi_1", payment_status: "paid", amount_total: 1900, currency: "usd", metadata: { payment_id: "p1" } } },
    });
    expect(parsed).toMatchObject({ kind: "checkout_completed", providerRef: "pi_1", amountCents: 1900, currency: "USD" });
    expect(parsed.metadata.payment_id).toBe("p1");
    expect(parseStripeEvent({ type: "customer.created", data: { object: {} } }).kind).toBe("ignored");
    expect(parseStripeEvent({ type: "payment_intent.payment_failed", data: { object: { id: "pi_2" } } }).kind).toBe("payment_failed");
  });

  it("builds a checkout form with metadata", () => {
    const form = stripeCheckoutForm({
      amountCents: 1900, currency: "USD", description: "Pro plan",
      successUrl: "https://e.test/ok", cancelUrl: "https://e.test/no",
      metadata: { payment_id: "p1" }, customerEmail: "a@b.test",
    });
    expect(form.get("mode")).toBe("payment");
    expect(form.get("line_items[0][price_data][unit_amount]")).toBe("1900");
    expect(form.get("metadata[payment_id]")).toBe("p1");
  });

  it("creates a checkout session through a mocked fetch", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "cs_9", url: "https://checkout.stripe.test/cs_9" }), { status: 200 }));
    const session = await createStripeCheckoutSession(
      { amountCents: 1900, currency: "USD", description: "Pro", successUrl: "https://e.test/ok", cancelUrl: "https://e.test/no", metadata: {} },
      fetchImpl as unknown as typeof fetch,
      { STRIPE_SECRET_KEY: "sk_test", STRIPE_WEBHOOK_SECRET: "whsec_test" },
    );
    expect(session).toEqual({ id: "cs_9", url: "https://checkout.stripe.test/cs_9" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

describe("M-Pesa Daraja helpers", () => {
  it("normalizes Kenyan phone numbers", () => {
    expect(normalizeMpesaPhone("0712345678")).toBe("254712345678");
    expect(normalizeMpesaPhone("+254 712 345 678")).toBe("254712345678");
    expect(normalizeMpesaPhone("0112345678")).toBe("254112345678");
    expect(normalizeMpesaPhone("712345678")).toBe("254712345678");
    expect(normalizeMpesaPhone("12345")).toBeNull();
    expect(normalizeMpesaPhone("0812345678")).toBeNull();
    expect(maskPhone("254712345678")).toBe("254712***678");
  });

  it("builds Daraja timestamp and STK password", () => {
    // 2026-12-21T09:05:03Z is 12:05:03 in Africa/Nairobi (UTC+3).
    expect(mpesaTimestamp(new Date("2026-12-21T09:05:03Z"))).toBe("20261221120503");
    const password = mpesaStkPassword("174379", "passkey", "20261221120503");
    expect(Buffer.from(password, "base64").toString("utf8")).toBe("174379passkey20261221120503");
  });

  it("parses success and failure callbacks", () => {
    const success = parseMpesaCallback({
      Body: { stkCallback: {
        MerchantRequestID: "m-1", CheckoutRequestID: "ws_CO_1", ResultCode: 0,
        ResultDesc: "The service request is processed successfully.",
        CallbackMetadata: { Item: [
          { Name: "Amount", Value: 2500 },
          { Name: "MpesaReceiptNumber", Value: "QK123ABC" },
          { Name: "PhoneNumber", Value: 254712345678 },
        ] },
      } },
    });
    expect(success).toMatchObject({
      checkoutRequestId: "ws_CO_1", resultCode: 0, amountKes: 2500, receipt: "QK123ABC",
    });
    const failure = parseMpesaCallback({
      Body: { stkCallback: { MerchantRequestID: "m-2", CheckoutRequestID: "ws_CO_2", ResultCode: 1032, ResultDesc: "Request cancelled by user." } },
    });
    expect(failure?.resultCode).toBe(1032);
    expect(failure?.amountKes).toBeNull();
    expect(parseMpesaCallback({ nope: true })).toBeNull();
  });

  it("sends an STK push through a mocked fetch (OAuth + processrequest)", async () => {
    const calls: { url: string; body?: string }[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body ? String(init.body) : undefined });
      if (String(url).includes("/oauth/")) {
        return new Response(JSON.stringify({ access_token: "token-1" }), { status: 200 });
      }
      return new Response(JSON.stringify({
        MerchantRequestID: "m-1", CheckoutRequestID: "ws_CO_9", ResponseCode: "0",
        CustomerMessage: "Success. Request accepted for processing.",
      }), { status: 200 });
    });
    const result = await mpesaStkPush(
      { phone: "0712345678", amountKes: 2500, accountReference: "INV-2026", description: "IAN TECH AI" },
      fetchImpl as unknown as typeof fetch,
      {
        MPESA_CONSUMER_KEY: "ck", MPESA_CONSUMER_SECRET: "cs", MPESA_SHORTCODE: "174379",
        MPESA_PASSKEY: "pk", MPESA_CALLBACK_URL: "https://example.test/api/billing/webhooks/mpesa",
        MPESA_ENV: "sandbox",
      },
    );
    expect(result.checkoutRequestId).toBe("ws_CO_9");
    expect(calls[0].url).toContain("sandbox.safaricom.co.ke/oauth");
    const sent = JSON.parse(calls[1].body || "{}");
    expect(sent).toMatchObject({
      BusinessShortCode: "174379", Amount: 2500, PartyA: "254712345678",
      PhoneNumber: "254712345678", TransactionType: "CustomerPayBillOnline",
    });
    expect(Buffer.from(sent.Password, "base64").toString("utf8")).toContain("174379pk");
  });
});

describe("analytics helpers", () => {
  it("clamps day windows", () => {
    expect(clampDays("30")).toBe(30);
    expect(clampDays("0")).toBe(30);
    expect(clampDays("9999")).toBe(365);
    expect(clampDays(undefined, 14)).toBe(14);
  });

  it("renders CSV with quoting and totals", () => {
    const csv = usageEventsToCsv([{
      request_id: "r1", api_key_id: "k1", key_name: 'Schemes, "prod"', application_id: "a1",
      provider: "openai-compatible", model: "gpt-4o", endpoint: "/api/v1/chat/completions",
      prompt_tokens: 10, completion_tokens: 5, estimated_cost_usd: 0.001,
      success: 1, error_code: "", duration_ms: 250, created_at: "2026-12-21T00:00:00Z",
    }]);
    const [header, line] = csv.trim().split("\n");
    expect(header).toContain("duration_ms");
    expect(line).toContain('"Schemes, ""prod"""');
    expect(line).toContain(",15,"); // total tokens
    expect(line.endsWith(",250")).toBe(true);
  });
});
