/**
 * Billing domain types + pure money/quota math.
 * No DB, no env, no network here so every rule is unit-testable.
 * Money is always integer minor units (cents) tagged with a currency.
 */

export type PlanSlug = string;

export type BillingPlan = {
  slug: PlanSlug;
  name: string;
  description: string;
  monthlyPriceUsdCents: number;
  monthlyPriceKesCents: number;
  requestsPerDay: number;
  tokensPerMonth: number;
  requestsPerMinute: number | null;
  overageUsdCentsPer1kTokens: number;
  features: string[];
  isActive: boolean;
  sortOrder: number;
};

/** Seed defaults, mirrored by migration 0003. Admin edits live in billing_plans. */
export const DEFAULT_PLANS: BillingPlan[] = [
  {
    slug: "free", name: "Free", description: "For evaluation and small integrations.",
    monthlyPriceUsdCents: 0, monthlyPriceKesCents: 0,
    requestsPerDay: 200, tokensPerMonth: 200_000, requestsPerMinute: 10,
    overageUsdCentsPer1kTokens: 0,
    features: ["200 requests/day", "200k tokens/month", "10 requests/minute", "Community support"],
    isActive: true, sortOrder: 1,
  },
  {
    slug: "pro", name: "Pro", description: "For production applications such as Schemes.",
    monthlyPriceUsdCents: 1900, monthlyPriceKesCents: 250_000,
    requestsPerDay: 5_000, tokensPerMonth: 10_000_000, requestsPerMinute: 120,
    overageUsdCentsPer1kTokens: 1,
    features: ["5,000 requests/day", "10M tokens/month", "120 requests/minute", "Usage-based overage billing", "Priority support"],
    isActive: true, sortOrder: 2,
  },
  {
    slug: "scale", name: "Scale", description: "For high-volume platforms.",
    monthlyPriceUsdCents: 9900, monthlyPriceKesCents: 1_290_000,
    requestsPerDay: 50_000, tokensPerMonth: 100_000_000, requestsPerMinute: 600,
    overageUsdCentsPer1kTokens: 1,
    features: ["50,000 requests/day", "100M tokens/month", "600 requests/minute", "Usage-based overage billing", "Priority support"],
    isActive: true, sortOrder: 3,
  },
];

export type SubscriptionStatus = "incomplete" | "trialing" | "active" | "past_due" | "canceled";
export type InvoiceStatus = "draft" | "open" | "paid" | "void" | "uncollectible";
export type PaymentStatus = "pending" | "succeeded" | "failed";
export type PaymentProvider = "manual" | "stripe" | "mpesa" | "free";

export type InvoiceLineItem = {
  description: string;
  quantity: number;
  unitAmountCents: number;
  amountCents: number;
};

/** A subscription only grants plan quota while active/trialing and in-period. */
export function subscriptionGrantsQuota(
  sub: { status: string; currentPeriodEnd?: string | Date | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!sub) return false;
  if (sub.status !== "active" && sub.status !== "trialing") return false;
  if (sub.currentPeriodEnd && new Date(sub.currentPeriodEnd).getTime() <= now.getTime()) return false;
  return true;
}

export type QuotaLimits = {
  requestsPerDay: number;
  tokensPerMonth: number;
  requestsPerMinute: number | null;
};

/**
 * Effective limit = the stricter of the per-key quota and the plan quota.
 * Existing key quotas always still apply; a plan can only tighten them.
 * `null` per-minute means unlimited on that side.
 */
export function effectiveLimits(key: QuotaLimits, plan: QuotaLimits | null): QuotaLimits {
  if (!plan) return key;
  const rpm =
    key.requestsPerMinute == null ? plan.requestsPerMinute
    : plan.requestsPerMinute == null ? key.requestsPerMinute
    : Math.min(key.requestsPerMinute, plan.requestsPerMinute);
  return {
    requestsPerDay: Math.min(key.requestsPerDay, plan.requestsPerDay),
    tokensPerMonth: Math.min(key.tokensPerMonth, plan.tokensPerMonth),
    requestsPerMinute: rpm,
  };
}

/**
 * Usage-based overage charge for a period.
 * Included tokens come from the plan; granted credits (token-denominated)
 * absorb overage before any money is charged.
 */
export function computeOverage(input: {
  tokensUsed: number;
  includedTokens: number;
  creditTokens: number;
  overageUsdCentsPer1kTokens: number;
}): { overageTokens: number; creditsAppliedTokens: number; billableTokens: number; amountCents: number } {
  const tokensUsed = Math.max(0, Math.floor(input.tokensUsed));
  const included = Math.max(0, Math.floor(input.includedTokens));
  const credits = Math.max(0, Math.floor(input.creditTokens));
  const overageTokens = Math.max(0, tokensUsed - included);
  const creditsAppliedTokens = Math.min(credits, overageTokens);
  const billableTokens = overageTokens - creditsAppliedTokens;
  const rate = Math.max(0, input.overageUsdCentsPer1kTokens);
  // Round up to whole cents so a fractional cent is never silently dropped.
  const amountCents = billableTokens === 0 || rate === 0 ? 0 : Math.ceil((billableTokens / 1000) * rate);
  return { overageTokens, creditsAppliedTokens, billableTokens, amountCents };
}

/** Build invoice line items + total from a plan fee and real period usage. */
export function buildInvoice(input: {
  plan: BillingPlan;
  currency: "USD" | "KES";
  tokensUsed: number;
  requestsUsed: number;
  creditTokens: number;
  periodLabel: string;
}): { lineItems: InvoiceLineItem[]; subtotalCents: number; totalCents: number; overage: ReturnType<typeof computeOverage> } {
  const planFeeCents = input.currency === "KES" ? input.plan.monthlyPriceKesCents : input.plan.monthlyPriceUsdCents;
  const overage = computeOverage({
    tokensUsed: input.tokensUsed,
    includedTokens: input.plan.tokensPerMonth,
    creditTokens: input.creditTokens,
    // Overage is priced in USD cents; KES invoices carry the plan fee only
    // until an admin sets a KES overage rate (never invent an FX conversion).
    overageUsdCentsPer1kTokens: input.currency === "USD" ? input.plan.overageUsdCentsPer1kTokens : 0,
  });
  const lineItems: InvoiceLineItem[] = [];
  if (planFeeCents > 0 || input.plan.slug === "free") {
    lineItems.push({
      description: `${input.plan.name} plan — ${input.periodLabel}`,
      quantity: 1,
      unitAmountCents: planFeeCents,
      amountCents: planFeeCents,
    });
  }
  if (overage.overageTokens > 0) {
    lineItems.push({
      description:
        `Token overage: ${overage.overageTokens.toLocaleString("en-US")} tokens beyond ` +
        `${input.plan.tokensPerMonth.toLocaleString("en-US")} included` +
        (overage.creditsAppliedTokens > 0
          ? ` (${overage.creditsAppliedTokens.toLocaleString("en-US")} covered by credits)`
          : ""),
      quantity: overage.billableTokens,
      unitAmountCents: 0,
      amountCents: overage.amountCents,
    });
  }
  const subtotalCents = lineItems.reduce((sum, item) => sum + item.amountCents, 0);
  return { lineItems, subtotalCents, totalCents: subtotalCents, overage };
}

/** Next monthly period [start, end) anchored at `from`. */
export function monthlyPeriod(from: Date = new Date()): { start: Date; end: Date } {
  const start = new Date(from.getTime());
  const end = new Date(from.getTime());
  end.setUTCMonth(end.getUTCMonth() + 1);
  return { start, end };
}

export function formatMoney(cents: number, currency: string): string {
  const amount = (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency} ${amount}`;
}

/** Validate an admin plan edit. Returns an error message or null. */
export function validatePlanPatch(patch: Partial<BillingPlan>): string | null {
  const intFields: [keyof BillingPlan, number, number][] = [
    ["monthlyPriceUsdCents", 0, 10_000_000],
    ["monthlyPriceKesCents", 0, 1_000_000_000],
    ["requestsPerDay", 1, 10_000_000],
    ["tokensPerMonth", 1, 10_000_000_000],
    ["overageUsdCentsPer1kTokens", 0, 100_000],
    ["sortOrder", 0, 10_000],
  ];
  for (const [field, min, max] of intFields) {
    const value = patch[field];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
      return `${field} must be an integer between ${min} and ${max}.`;
    }
  }
  if (patch.requestsPerMinute !== undefined && patch.requestsPerMinute !== null) {
    if (!Number.isInteger(patch.requestsPerMinute) || patch.requestsPerMinute < 1 || patch.requestsPerMinute > 100_000) {
      return "requestsPerMinute must be null or an integer between 1 and 100,000.";
    }
  }
  if (patch.name !== undefined && (patch.name.trim().length < 1 || patch.name.length > 120)) {
    return "name must be 1-120 characters.";
  }
  return null;
}
