import { randomUUID } from "node:crypto";
import { execute, rows, withTransaction } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hasSliceASchema } from "@/lib/usage";
import {
  buildInvoice, DEFAULT_PLANS, monthlyPeriod, subscriptionGrantsQuota, validatePlanPatch,
  type BillingPlan, type InvoiceLineItem,
} from "@/lib/billing/plans";
import { paymentReadiness } from "@/lib/billing/payments";

/**
 * Billing persistence. Every function degrades honestly when migration 0003
 * has not been applied: reads return the seeded plan defaults / empty lists,
 * writes throw a clear "run db:migrate" error. No balances are fabricated —
 * invoices and credits are computed only from real usage_events / ledger rows.
 */

export async function billingSchemaReady(): Promise<boolean> {
  return hasSliceASchema();
}

async function requireBillingSchema() {
  if (!(await hasSliceASchema())) {
    throw new Error("Billing needs migration 0003. Run db:migrate first.");
  }
}

type PlanRow = {
  slug: string; name: string; description: string;
  monthly_price_usd_cents: number; monthly_price_kes_cents: number;
  requests_per_day: number; tokens_per_month: number; requests_per_minute: number | null;
  overage_usd_cents_per_1k_tokens: number; features: string | string[];
  is_active: number; sort_order: number;
};

function planFromRow(row: PlanRow): BillingPlan {
  let features: string[] = [];
  try { features = Array.isArray(row.features) ? row.features : JSON.parse(row.features || "[]"); } catch { features = []; }
  return {
    slug: row.slug,
    name: row.name,
    description: row.description || "",
    monthlyPriceUsdCents: Number(row.monthly_price_usd_cents),
    monthlyPriceKesCents: Number(row.monthly_price_kes_cents),
    requestsPerDay: Number(row.requests_per_day),
    tokensPerMonth: Number(row.tokens_per_month),
    requestsPerMinute: row.requests_per_minute == null ? null : Number(row.requests_per_minute),
    overageUsdCentsPer1kTokens: Number(row.overage_usd_cents_per_1k_tokens),
    features,
    isActive: Number(row.is_active) !== 0,
    sortOrder: Number(row.sort_order),
  };
}

export async function listPlans(includeInactive = false): Promise<BillingPlan[]> {
  if (!(await hasSliceASchema())) return DEFAULT_PLANS.filter((plan) => includeInactive || plan.isActive);
  const found = await rows<PlanRow>(
    `SELECT * FROM billing_plans ${includeInactive ? "" : "WHERE is_active=1"} ORDER BY sort_order, slug`,
  );
  return found.length ? found.map(planFromRow) : DEFAULT_PLANS;
}

export async function getPlan(slug: string): Promise<BillingPlan | null> {
  const plans = await listPlans(true);
  return plans.find((plan) => plan.slug === slug) || null;
}

export async function updatePlan(slug: string, patch: Partial<BillingPlan>, actor: string): Promise<BillingPlan> {
  await requireBillingSchema();
  const error = validatePlanPatch(patch);
  if (error) throw new Error(error);
  const existing = await getPlan(slug);
  if (!existing) throw new Error("Plan does not exist.");
  const merged: BillingPlan = { ...existing, ...patch, slug: existing.slug };
  await execute(
    `UPDATE billing_plans SET name=?,description=?,monthly_price_usd_cents=?,monthly_price_kes_cents=?,
       requests_per_day=?,tokens_per_month=?,requests_per_minute=?,overage_usd_cents_per_1k_tokens=?,
       features=?,is_active=?,sort_order=?,updated_at=CURRENT_TIMESTAMP WHERE slug=?`,
    [merged.name.trim().slice(0, 120), merged.description.slice(0, 1000), merged.monthlyPriceUsdCents,
     merged.monthlyPriceKesCents, merged.requestsPerDay, merged.tokensPerMonth, merged.requestsPerMinute,
     merged.overageUsdCentsPer1kTokens, JSON.stringify(merged.features.slice(0, 20)),
     merged.isActive ? 1 : 0, merged.sortOrder, slug],
  );
  await audit("billing.plan_updated", actor, "billing_plan", slug, {
    monthlyPriceUsdCents: merged.monthlyPriceUsdCents, monthlyPriceKesCents: merged.monthlyPriceKesCents,
    requestsPerDay: merged.requestsPerDay, tokensPerMonth: merged.tokensPerMonth,
  });
  return (await getPlan(slug))!;
}

export type SubscriptionRow = {
  id: string; user_id: string; application_id: string | null; plan_slug: string;
  status: string; provider: string; provider_subscription_id: string | null;
  current_period_start: string | null; current_period_end: string | null;
  cancel_at_period_end: number; created_at: string; updated_at: string;
};

/** The subscription that currently governs quota for a user/application. */
export async function activeSubscription(userId: string, applicationId?: string | null): Promise<(SubscriptionRow & { plan: BillingPlan }) | null> {
  if (!(await hasSliceASchema())) return null;
  const candidates = await rows<SubscriptionRow>(
    `SELECT * FROM subscriptions
      WHERE status IN ('active','trialing')
        AND (current_period_end IS NULL OR current_period_end>CURRENT_TIMESTAMP)
        AND (user_id=? OR (?::text IS NOT NULL AND application_id=?))
      ORDER BY CASE WHEN application_id IS NOT NULL AND application_id=? THEN 0 ELSE 1 END, created_at DESC
      LIMIT 1`,
    [userId, applicationId || null, applicationId || null, applicationId || null],
  );
  const sub = candidates[0];
  if (!sub || !subscriptionGrantsQuota({ status: sub.status, currentPeriodEnd: sub.current_period_end })) return null;
  const plan = await getPlan(sub.plan_slug);
  return plan ? { ...sub, plan } : null;
}

export async function currentSubscription(userId: string): Promise<SubscriptionRow | null> {
  if (!(await hasSliceASchema())) return null;
  const found = await rows<SubscriptionRow>(
    "SELECT * FROM subscriptions WHERE user_id=? ORDER BY created_at DESC LIMIT 1",
    [userId],
  );
  return found[0] || null;
}

/**
 * Subscribe a user to a plan.
 * - Free plan: activates immediately.
 * - Paid plan + `activateManually` (admin action): activates, invoice issued open.
 * - Paid plan otherwise: subscription is `incomplete` with an open invoice;
 *   it activates only when a payment succeeds (Stripe/M-Pesa webhook/callback).
 */
export async function subscribe(input: {
  userId: string;
  planSlug: string;
  applicationId?: string | null;
  currency?: "USD" | "KES";
  activateManually?: boolean;
  actor: string;
}) {
  await requireBillingSchema();
  const plan = await getPlan(input.planSlug);
  if (!plan || !plan.isActive) throw new Error("That plan is not available.");
  const currency = input.currency || "USD";
  const priceCents = currency === "KES" ? plan.monthlyPriceKesCents : plan.monthlyPriceUsdCents;
  const isFree = plan.monthlyPriceUsdCents <= 0 && plan.monthlyPriceKesCents <= 0;
  if (!isFree && priceCents <= 0) {
    throw new Error(`The ${plan.name} plan has no ${currency} price configured.`);
  }
  const activate = isFree || Boolean(input.activateManually);
  const { start, end } = monthlyPeriod();
  const id = randomUUID();

  // Supersede any previous live subscription for this user/application scope.
  await execute(
    `UPDATE subscriptions SET status='canceled',cancel_at_period_end=0,updated_at=CURRENT_TIMESTAMP
      WHERE user_id=? AND status IN ('active','trialing','incomplete','past_due')
        AND ((?::text IS NULL AND application_id IS NULL) OR application_id=?)`,
    [input.userId, input.applicationId || null, input.applicationId || null],
  );
  await execute(
    `INSERT INTO subscriptions (id,user_id,application_id,plan_slug,status,provider,current_period_start,current_period_end)
     VALUES (?,?,?,?,?,?,?,?)`,
    [id, input.userId, input.applicationId || null, plan.slug,
     activate ? "active" : "incomplete", isFree ? "free" : "manual",
     start.toISOString(), end.toISOString()],
  );
  await audit("billing.subscribed", input.actor, "subscription", id, {
    plan: plan.slug, status: activate ? "active" : "incomplete", currency,
  });

  let invoice = null;
  if (!isFree) {
    invoice = await createInvoice({
      userId: input.userId,
      applicationId: input.applicationId || null,
      subscriptionId: id,
      currency,
      lineItems: [{
        description: `${plan.name} plan — ${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}`,
        quantity: 1, unitAmountCents: priceCents, amountCents: priceCents,
      }],
      periodStart: start, periodEnd: end,
      actor: input.actor,
    });
  }
  const subscription = (await rows<SubscriptionRow>("SELECT * FROM subscriptions WHERE id=? LIMIT 1", [id]))[0];
  return { subscription, plan, invoice, requiresPayment: !activate && !isFree };
}

export async function cancelSubscription(userId: string, actor: string, immediate = false) {
  await requireBillingSchema();
  const sub = await currentSubscription(userId);
  if (!sub || sub.status === "canceled") throw new Error("There is no subscription to cancel.");
  if (immediate) {
    await execute("UPDATE subscriptions SET status='canceled',updated_at=CURRENT_TIMESTAMP WHERE id=?", [sub.id]);
  } else {
    await execute("UPDATE subscriptions SET cancel_at_period_end=1,updated_at=CURRENT_TIMESTAMP WHERE id=?", [sub.id]);
  }
  await audit("billing.subscription_canceled", actor, "subscription", sub.id, { immediate });
  return (await rows<SubscriptionRow>("SELECT * FROM subscriptions WHERE id=? LIMIT 1", [sub.id]))[0];
}

function invoiceNumber(): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `INV-${stamp}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

export async function createInvoice(input: {
  userId: string;
  applicationId?: string | null;
  subscriptionId?: string | null;
  currency: "USD" | "KES";
  lineItems: InvoiceLineItem[];
  periodStart?: Date | null;
  periodEnd?: Date | null;
  status?: "draft" | "open";
  actor: string;
}) {
  await requireBillingSchema();
  const total = input.lineItems.reduce((sum, item) => sum + item.amountCents, 0);
  const id = randomUUID();
  const due = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  await execute(
    `INSERT INTO invoices (id,number,user_id,application_id,subscription_id,status,currency,
       subtotal_cents,total_cents,amount_paid_cents,period_start,period_end,due_at,line_items)
     VALUES (?,?,?,?,?,?,?,?,?,0,?,?,?,?)`,
    [id, invoiceNumber(), input.userId, input.applicationId || null, input.subscriptionId || null,
     total <= 0 ? "paid" : input.status || "open", input.currency, total, total,
     input.periodStart?.toISOString() || null, input.periodEnd?.toISOString() || null,
     due.toISOString(), JSON.stringify(input.lineItems)],
  );
  await audit("billing.invoice_created", input.actor, "invoice", id, { totalCents: total, currency: input.currency });
  return getInvoice(id);
}

export async function getInvoice(id: string) {
  if (!(await hasSliceASchema())) return null;
  const found = await rows<Record<string, unknown>>("SELECT * FROM invoices WHERE id=? LIMIT 1", [id]);
  return found[0] || null;
}

export async function listInvoices(userId: string, limit = 50) {
  if (!(await hasSliceASchema())) return [];
  return rows(
    "SELECT * FROM invoices WHERE user_id=? ORDER BY created_at DESC LIMIT ?",
    [userId, Math.min(200, Math.max(1, Math.floor(limit)))],
  );
}

export async function listPayments(userId: string, limit = 50) {
  if (!(await hasSliceASchema())) return [];
  return rows(
    "SELECT id,invoice_id,subscription_id,provider,provider_ref,amount_cents,currency,status,phone_masked,failure_reason,created_at,updated_at FROM payments WHERE user_id=? ORDER BY created_at DESC LIMIT ?",
    [userId, Math.min(200, Math.max(1, Math.floor(limit)))],
  );
}

export async function creditBalance(userId: string, applicationId?: string | null): Promise<number> {
  if (!(await hasSliceASchema())) return 0;
  const [row] = await rows<{ balance: number }>(
    `SELECT COALESCE(SUM(delta_tokens),0) AS balance FROM credit_ledger
      WHERE user_id=? AND ((? IS NULL AND application_id IS NULL) OR application_id=? OR application_id IS NULL)`,
    [userId, applicationId || null, applicationId || null],
  );
  return Number(row?.balance || 0);
}

export async function listCredits(userId: string, limit = 50) {
  if (!(await hasSliceASchema())) return [];
  return rows(
    "SELECT * FROM credit_ledger WHERE user_id=? ORDER BY created_at DESC LIMIT ?",
    [userId, Math.min(200, Math.max(1, Math.floor(limit)))],
  );
}

export async function grantCredits(input: {
  userId: string; applicationId?: string | null; deltaTokens: number; reason: string; actor: string;
}) {
  await requireBillingSchema();
  if (!Number.isInteger(input.deltaTokens) || input.deltaTokens === 0 || Math.abs(input.deltaTokens) > 10_000_000_000) {
    throw new Error("Credit adjustment must be a non-zero integer number of tokens.");
  }
  const id = randomUUID();
  await execute(
    "INSERT INTO credit_ledger (id,user_id,application_id,delta_tokens,reason,reference,created_by) VALUES (?,?,?,?,?,?,?)",
    [id, input.userId, input.applicationId || null, input.deltaTokens, input.reason.slice(0, 120), "manual", input.actor],
  );
  await audit("billing.credits_adjusted", input.actor, "credit_ledger", id, { deltaTokens: input.deltaTokens });
  return { id, balance: await creditBalance(input.userId, input.applicationId) };
}

/**
 * Generate a usage-based invoice from real usage_events in a period:
 * plan fee + token overage beyond the plan allowance, credits applied first.
 * Credits consumed by the invoice are debited from the ledger afterwards.
 */
export async function generateUsageInvoice(input: {
  userId: string;
  applicationId?: string | null;
  periodStart: Date;
  periodEnd: Date;
  currency?: "USD" | "KES";
  actor: string;
}) {
  await requireBillingSchema();
  if (!(input.periodEnd > input.periodStart)) throw new Error("Invoice period end must be after its start.");
  const sub = await activeSubscription(input.userId, input.applicationId);
  const plan = sub?.plan || (await getPlan("free"))!;
  const currency = input.currency || "USD";

  const [usage] = await rows<{ requests: number; tokens: number; cost: string | number }>(
    `SELECT COUNT(*) AS requests,
            COALESCE(SUM(prompt_tokens+completion_tokens),0) AS tokens,
            COALESCE(SUM(estimated_cost_usd),0) AS cost
       FROM usage_events
      WHERE user_id=? AND created_at>=? AND created_at<?
        AND (?::text IS NULL OR application_id=?)`,
    [input.userId, input.periodStart.toISOString(), input.periodEnd.toISOString(),
     input.applicationId || null, input.applicationId || null],
  );
  const tokensUsed = Number(usage?.tokens || 0);
  const requestsUsed = Number(usage?.requests || 0);
  const credits = await creditBalance(input.userId, input.applicationId);
  const periodLabel = `${input.periodStart.toISOString().slice(0, 10)} to ${input.periodEnd.toISOString().slice(0, 10)}`;
  const built = buildInvoice({ plan, currency, tokensUsed, requestsUsed, creditTokens: credits, periodLabel });

  const invoice = await createInvoice({
    userId: input.userId,
    applicationId: input.applicationId || null,
    subscriptionId: sub?.id || null,
    currency,
    lineItems: built.lineItems,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    actor: input.actor,
  });

  if (built.overage.creditsAppliedTokens > 0 && invoice) {
    await execute(
      "INSERT INTO credit_ledger (id,user_id,application_id,delta_tokens,reason,reference,created_by) VALUES (?,?,?,?,?,?,?)",
      [randomUUID(), input.userId, input.applicationId || null, -built.overage.creditsAppliedTokens,
       "Applied to invoice overage", String(invoice.id), input.actor],
    );
  }
  return {
    invoice,
    usage: { requests: requestsUsed, tokens: tokensUsed, estimatedCostUsd: Number(usage?.cost || 0) },
    overage: built.overage,
    plan: plan.slug,
  };
}

/** Usage in the current subscription period (or calendar month) for the UI. */
export async function periodUsage(userId: string) {
  const sub = await activeSubscription(userId);
  const now = new Date();
  const start = sub?.current_period_start ? new Date(sub.current_period_start)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = sub?.current_period_end ? new Date(sub.current_period_end)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const [usage] = await rows<{ requests: number; tokens: number; cost: string | number; failures: number }>(
    `SELECT COUNT(*) AS requests, COALESCE(SUM(prompt_tokens+completion_tokens),0) AS tokens,
            COALESCE(SUM(estimated_cost_usd),0) AS cost,
            SUM(CASE WHEN success=0 THEN 1 ELSE 0 END) AS failures
       FROM usage_events WHERE user_id=? AND created_at>=? AND created_at<?`,
    [userId, start.toISOString(), end.toISOString()],
  );
  return {
    periodStart: start.toISOString(),
    periodEnd: end.toISOString(),
    requests: Number(usage?.requests || 0),
    tokens: Number(usage?.tokens || 0),
    estimatedCostUsd: Number(usage?.cost || 0),
    failures: Number(usage?.failures || 0),
    plan: sub?.plan || null,
  };
}

export async function recordPendingPayment(input: {
  userId: string;
  invoiceId?: string | null;
  subscriptionId?: string | null;
  provider: "stripe" | "mpesa";
  providerRef?: string | null;
  checkoutRequestId?: string | null;
  merchantRequestId?: string | null;
  amountCents: number;
  currency: string;
  phoneMasked?: string;
  metadata?: Record<string, unknown>;
}) {
  await requireBillingSchema();
  const id = randomUUID();
  await execute(
    `INSERT INTO payments (id,user_id,invoice_id,subscription_id,provider,provider_ref,
       checkout_request_id,merchant_request_id,amount_cents,currency,status,phone_masked,metadata)
     VALUES (?,?,?,?,?,?,?,?,?,?,'pending',?,?)`,
    [id, input.userId, input.invoiceId || null, input.subscriptionId || null, input.provider,
     input.providerRef || null, input.checkoutRequestId || null, input.merchantRequestId || null,
     Math.round(input.amountCents), input.currency, input.phoneMasked || "",
     JSON.stringify(input.metadata || {})],
  );
  return id;
}

/**
 * Mark a payment succeeded (idempotent) and settle its invoice/subscription.
 * Returns false when the payment was already settled (webhook replay).
 */
export async function settlePayment(input: {
  paymentId?: string;
  provider: string;
  providerRef?: string;
  checkoutRequestId?: string;
  amountCents?: number;
  currency?: string;
  receipt?: string;
}): Promise<{ settled: boolean; paymentId: string | null }> {
  await requireBillingSchema();
  return withTransaction(async (connection) => {
    let found: Record<string, unknown>[] = [];
    if (input.paymentId) {
      const [result] = await connection.execute("SELECT * FROM payments WHERE id=? FOR UPDATE", [input.paymentId]);
      found = result as Record<string, unknown>[];
    } else if (input.checkoutRequestId) {
      const [result] = await connection.execute(
        "SELECT * FROM payments WHERE provider=? AND checkout_request_id=? ORDER BY created_at DESC LIMIT 1 FOR UPDATE",
        [input.provider, input.checkoutRequestId],
      );
      found = result as Record<string, unknown>[];
    } else if (input.providerRef) {
      const [result] = await connection.execute(
        "SELECT * FROM payments WHERE provider=? AND (provider_ref=? OR id=?) ORDER BY created_at DESC LIMIT 1 FOR UPDATE",
        [input.provider, input.providerRef, input.providerRef],
      );
      found = result as Record<string, unknown>[];
    }
    const payment = found[0];
    if (!payment) return { settled: false, paymentId: null };
    if (payment.status === "succeeded") return { settled: false, paymentId: String(payment.id) };

    const amountCents = input.amountCents ?? Number(payment.amount_cents);
    await connection.execute(
      "UPDATE payments SET status='succeeded',provider_ref=COALESCE(provider_ref,?),amount_cents=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [input.receipt || input.providerRef || null, Math.round(amountCents), payment.id],
    );

    if (payment.invoice_id) {
      await connection.execute(
        `UPDATE invoices SET amount_paid_cents=amount_paid_cents+?,
           status=CASE WHEN amount_paid_cents+? >= total_cents THEN 'paid' ELSE status END,
           paid_at=CASE WHEN amount_paid_cents+? >= total_cents THEN CURRENT_TIMESTAMP ELSE paid_at END,
           provider=?,updated_at=CURRENT_TIMESTAMP
         WHERE id=?`,
        [Math.round(amountCents), Math.round(amountCents), Math.round(amountCents), input.provider, payment.invoice_id],
      );
    }
    if (payment.subscription_id) {
      const { start, end } = monthlyPeriod();
      await connection.execute(
        `UPDATE subscriptions SET status='active',provider=?,
           current_period_start=?,current_period_end=?,cancel_at_period_end=0,updated_at=CURRENT_TIMESTAMP
         WHERE id=? AND status IN ('incomplete','past_due','active','trialing')`,
        [input.provider, start.toISOString(), end.toISOString(), payment.subscription_id],
      );
    }
    return { settled: true, paymentId: String(payment.id) };
  });
}

export async function failPayment(input: {
  provider: string;
  checkoutRequestId?: string;
  providerRef?: string;
  reason: string;
}): Promise<boolean> {
  await requireBillingSchema();
  const result = input.checkoutRequestId
    ? await execute(
        "UPDATE payments SET status='failed',failure_reason=?,updated_at=CURRENT_TIMESTAMP WHERE provider=? AND checkout_request_id=? AND status='pending'",
        [input.reason.slice(0, 300), input.provider, input.checkoutRequestId],
      )
    : await execute(
        "UPDATE payments SET status='failed',failure_reason=?,updated_at=CURRENT_TIMESTAMP WHERE provider=? AND provider_ref=? AND status='pending'",
        [input.reason.slice(0, 300), input.provider, input.providerRef || ""],
      );
  return result.affectedRows > 0;
}

export async function billingOverview(userId: string) {
  const [plans, subscription, invoices, payments, credits, creditEntries, usage] = await Promise.all([
    listPlans(true),
    currentSubscription(userId),
    listInvoices(userId),
    listPayments(userId),
    creditBalance(userId),
    listCredits(userId, 20),
    periodUsage(userId),
  ]);
  return {
    schemaReady: await hasSliceASchema(),
    providers: paymentReadiness(),
    plans,
    subscription,
    invoices,
    payments,
    creditBalanceTokens: credits,
    creditEntries,
    periodUsage: usage,
  };
}
