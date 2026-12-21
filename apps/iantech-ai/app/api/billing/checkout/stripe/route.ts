import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";
import { jsonError } from "@/lib/http";
import {
  createStripeCheckoutSession, PaymentNotConfiguredError, paymentReadiness,
} from "@/lib/billing/payments";
import {
  currentSubscription, getInvoice, listInvoices, recordPendingPayment, subscribe,
} from "@/lib/billing/service";

export const runtime = "nodejs";
import { withIdempotency } from "@/lib/idempotency";

const schema = z.object({
  invoiceId: z.string().uuid().optional(),
  planSlug: z.string().min(1).max(40).optional(),
  applicationId: z.string().uuid().nullable().optional(),
}).strict().refine((body) => Boolean(body.invoiceId) !== Boolean(body.planSlug), {
  message: "Provide exactly one of invoiceId or planSlug.",
});

/**
 * Start a Stripe Checkout session for an open invoice, or for a plan
 * (creates an incomplete subscription + open invoice first; the webhook
 * activates it after payment). Returns 503 when Stripe env names are absent.
 */
export async function POST(request: NextRequest) {
  return withIdempotency(request, "app/api/billing/checkout/stripe/route.ts", () => postInner(request));
}
async function postInner(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const readiness = paymentReadiness().stripe;
  if (!readiness.configured) {
    const error = new PaymentNotConfiguredError("Stripe", readiness.missing);
    return jsonError(error.message, 503, error.code);
  }
  try {
    const body = schema.parse(await request.json());
    let invoice: Record<string, unknown> | null = null;
    let subscriptionId: string | null = null;

    if (body.invoiceId) {
      invoice = await getInvoice(body.invoiceId);
      if (!invoice || invoice.user_id !== user.userId) return jsonError("Invoice does not exist.", 404, "not_found");
      subscriptionId = (invoice.subscription_id as string | null) || null;
    } else {
      const existing = await currentSubscription(user.userId);
      if (existing && existing.status === "incomplete" && existing.plan_slug === body.planSlug) {
        subscriptionId = existing.id;
        const open = (await listInvoices(user.userId)).find(
          (row) => (row as Record<string, unknown>).subscription_id === existing.id
            && (row as Record<string, unknown>).status === "open",
        ) as Record<string, unknown> | undefined;
        invoice = open || null;
      }
      if (!invoice) {
        const result = await subscribe({
          userId: user.userId, planSlug: body.planSlug!, applicationId: body.applicationId || null,
          currency: "USD", actor: user.userId,
        });
        if (!result.invoice) return jsonError("This plan does not require payment.", 400, "invalid_request");
        invoice = result.invoice as Record<string, unknown>;
        subscriptionId = result.subscription.id;
      }
    }

    const amountCents = Number(invoice.total_cents) - Number(invoice.amount_paid_cents || 0);
    if (invoice.status !== "open" || amountCents <= 0) {
      return jsonError("This invoice is not open for payment.", 400, "invalid_request");
    }
    const currency = String(invoice.currency || "USD");
    const paymentId = await recordPendingPayment({
      userId: user.userId,
      invoiceId: String(invoice.id),
      subscriptionId,
      provider: "stripe",
      amountCents,
      currency,
      metadata: { invoiceNumber: String(invoice.number || "") },
    });

    const origin = (process.env.APP_PUBLIC_ORIGIN || new URL(request.url).origin).replace(/\/$/, "");
    const session = await createStripeCheckoutSession({
      amountCents,
      currency,
      description: `IAN TECH AI invoice ${String(invoice.number || invoice.id)}`,
      successUrl: process.env.STRIPE_SUCCESS_URL || `${origin}/billing?checkout=success`,
      cancelUrl: process.env.STRIPE_CANCEL_URL || `${origin}/billing?checkout=canceled`,
      customerEmail: user.email || undefined,
      metadata: {
        payment_id: paymentId,
        invoice_id: String(invoice.id),
        subscription_id: subscriptionId || "",
        user_id: user.userId,
      },
    });
    await execute("UPDATE payments SET provider_ref=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [session.id, paymentId]);
    return NextResponse.json(
      { data: { checkoutUrl: session.url, sessionId: session.id, paymentId, invoiceId: invoice.id } },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof PaymentNotConfiguredError) return jsonError(error.message, 503, error.code);
    return jsonError(error instanceof Error ? error.message : "Stripe checkout failed.", 400, "invalid_request");
  }
}
