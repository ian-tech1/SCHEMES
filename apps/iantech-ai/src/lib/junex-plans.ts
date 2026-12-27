/**
 * Junex plans — the public IAN TECH AI plan catalogue.
 *
 * Pure data + quota math: no DB, no env, no network, so every rule is
 * unit-testable and the same definitions can drive the pricing page,
 * the docs and (once reconciled) billing enforcement.
 *
 * NOTE: `src/lib/billing/plans.ts` still seeds the older billing plans
 * (Free 200/day, Pro KES 2,500, Scale KES 12,900) into the database.
 * Junex is the advertised catalogue; billing enforcement must be
 * reconciled to these numbers before a customer is charged from them.
 *
 * Money is Kenyan shillings. `null` limits mean unlimited (fair use).
 */

export type JunexPlanSlug = "free" | "pro" | "enterprise";

export type JunexPlan = {
  slug: JunexPlanSlug;
  name: string;
  tagline: string;
  /** Monthly price in whole KES (0 = free). */
  priceKesPerMonth: number;
  /** Monthly price in KES cents, matching the billing money convention. */
  priceKesCentsPerMonth: number;
  currency: "KES";
  /** Requests allowed per day; `null` = unlimited. */
  requestsPerDay: number | null;
  /** Burst rate limit; `null` = no per-minute cap. */
  requestsPerMinute: number | null;
  /** Concurrent in-flight requests; `null` = no fixed cap. */
  maxConcurrentRequests: number | null;
  /** API keys included; `null` = unlimited. */
  maxApiKeys: number | null;
  features: string[];
  highlighted: boolean;
  cta: { label: string; href: string };
  sortOrder: number;
};

export const JUNEX_PLANS: JunexPlan[] = [
  {
    slug: "free",
    name: "Free",
    tagline: "Try the API and build your first integration.",
    priceKesPerMonth: 0,
    priceKesCentsPerMonth: 0,
    currency: "KES",
    requestsPerDay: 50,
    requestsPerMinute: 5,
    maxConcurrentRequests: 1,
    maxApiKeys: 1,
    features: [
      "50 requests/day",
      "5 requests/minute",
      "1 API key",
      "Chat, models and API Explorer access",
      "Community support",
    ],
    highlighted: false,
    cta: { label: "Start free", href: "/keys" },
    sortOrder: 1,
  },
  {
    slug: "pro",
    name: "Pro",
    tagline: "For production apps, school systems and WhatsApp bots.",
    priceKesPerMonth: 350,
    priceKesCentsPerMonth: 35_000,
    currency: "KES",
    requestsPerDay: 10_000,
    requestsPerMinute: 60,
    maxConcurrentRequests: 5,
    maxApiKeys: 10,
    features: [
      "10,000 requests/day",
      "60 requests/minute",
      "Up to 10 API keys",
      "Bots, documents and knowledge base (RAG)",
      "Usage analytics and priority support",
    ],
    highlighted: true,
    cta: { label: "Upgrade to Pro", href: "/billing" },
    sortOrder: 2,
  },
  {
    slug: "enterprise",
    name: "Enterprise",
    tagline: "Unlimited volume for platforms and institutions.",
    priceKesPerMonth: 1_500,
    priceKesCentsPerMonth: 150_000,
    currency: "KES",
    requestsPerDay: null,
    requestsPerMinute: null,
    maxConcurrentRequests: null,
    maxApiKeys: null,
    features: [
      "Unlimited requests/day (fair use)",
      "No per-minute rate cap",
      "Unlimited API keys",
      "Bots, documents, knowledge base and exports",
      "Priority support and custom limits on request",
    ],
    highlighted: false,
    cta: { label: "Go Enterprise", href: "/billing" },
    sortOrder: 3,
  },
];

const BY_SLUG = new Map<string, JunexPlan>(JUNEX_PLANS.map((plan) => [plan.slug, plan]));

export function isJunexPlanSlug(value: unknown): value is JunexPlanSlug {
  return typeof value === "string" && BY_SLUG.has(value.trim().toLowerCase());
}

/** Look a plan up by slug (case/whitespace tolerant); `null` if unknown. */
export function getJunexPlan(slug: string | null | undefined): JunexPlan | null {
  if (!slug) return null;
  return BY_SLUG.get(slug.trim().toLowerCase()) ?? null;
}

/** The plan every new account starts on. */
export const JUNEX_DEFAULT_PLAN: JunexPlan = JUNEX_PLANS[0];

/** "KES 0", "KES 350", "KES 1,500" — whole shillings, no decimals. */
export function formatJunexPrice(plan: JunexPlan): string {
  return `KES ${plan.priceKesPerMonth.toLocaleString("en-KE")}`;
}

/** "50 requests/day", "10,000 requests/day", "Unlimited requests/day". */
export function formatDailyLimit(plan: JunexPlan): string {
  return plan.requestsPerDay === null
    ? "Unlimited requests/day"
    : `${plan.requestsPerDay.toLocaleString("en-KE")} requests/day`;
}

/** "5 requests/minute" or "No per-minute cap". */
export function formatRateLimit(plan: JunexPlan): string {
  return plan.requestsPerMinute === null
    ? "No per-minute cap"
    : `${plan.requestsPerMinute.toLocaleString("en-KE")} requests/minute`;
}

export type JunexQuotaDecision = {
  allowed: boolean;
  /** Why the request was refused; `null` when allowed. */
  reason: "daily_limit" | "rate_limit" | null;
  /** Daily limit of the plan; `null` = unlimited. */
  dailyLimit: number | null;
  /** Requests left today after counting usage so far; `null` = unlimited. */
  remainingToday: number | null;
  /** Per-minute limit of the plan; `null` = no cap. */
  requestsPerMinute: number | null;
  /** Suggested `Retry-After` seconds when refused; `null` when allowed. */
  retryAfterSeconds: number | null;
};

/**
 * Decide whether one more request fits the plan, given how many requests
 * were already made today and in the last minute. Pure: callers own the
 * counters (and the clock — daily windows reset at midnight Africa/Nairobi
 * for Kenyan accounts unless the account says otherwise).
 */
export function evaluateJunexQuota(
  planOrSlug: JunexPlan | JunexPlanSlug | string,
  usage: { requestsToday: number; requestsLastMinute?: number },
): JunexQuotaDecision {
  const plan = typeof planOrSlug === "string" ? getJunexPlan(planOrSlug) : planOrSlug;
  if (!plan) throw new Error(`Unknown Junex plan: ${String(planOrSlug)}`);
  const today = Math.max(0, Math.floor(usage.requestsToday));
  const lastMinute = Math.max(0, Math.floor(usage.requestsLastMinute ?? 0));
  const remainingToday =
    plan.requestsPerDay === null ? null : Math.max(0, plan.requestsPerDay - today);
  const base = {
    dailyLimit: plan.requestsPerDay,
    remainingToday,
    requestsPerMinute: plan.requestsPerMinute,
  };
  if (plan.requestsPerDay !== null && today >= plan.requestsPerDay) {
    return { ...base, allowed: false, reason: "daily_limit", retryAfterSeconds: 3600 };
  }
  if (plan.requestsPerMinute !== null && lastMinute >= plan.requestsPerMinute) {
    return { ...base, allowed: false, reason: "rate_limit", retryAfterSeconds: 60 };
  }
  return { ...base, allowed: true, reason: null, retryAfterSeconds: null };
}

/** Ordering helper: free < pro < enterprise. Unknown slugs rank below free. */
export function junexPlanRank(slug: string | null | undefined): number {
  return getJunexPlan(slug)?.sortOrder ?? 0;
}

/** True when moving from `from` to `to` is an upgrade (not same/downgrade). */
export function isJunexUpgrade(from: string, to: string): boolean {
  return junexPlanRank(to) > junexPlanRank(from) && getJunexPlan(from) !== null;
}
