import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import {
  maskPhone, mpesaStkPush, normalizeMpesaPhone, PaymentNotConfiguredError, paymentReadiness,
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
  phone: z.string().trim().min(9).max(20),
}).strict().refine((body) => Boolean(body.invoiceId) !== Boolean(body.planSlug), {
  message: "Provide exactly one of invoiceId or planSlug.",
});

/**
 * Send an M-Pesa Daraja STK Push for an open KES invoice, or for a plan
 * (creates an incomplete subscription + KES invoice first; the Daraja
 * callback activates it after payment). 503 when MPESA_* env names absent.
 */
export async function POST(request: NextRequest) {
  return withIdempotency(request, "app/api/billing/checkout/mpesa/route.ts", () => postInner(request));
}
async function postInner(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const readiness = paymentReadiness().mpesa;
  if (!readiness.configured) {
    const error = new PaymentNotConfiguredError("M-Pesa", readiness.missing);
    return jsonError(error.message, 503, error.code);
  }
  try {
    const body = schema.parse(await request.json());
    const phone = normalizeMpesaPhone(body.phone);
    if (!phone) return jsonError("Enter a valid Kenyan M-Pesa phone number (e.g. 07XXXXXXXX).", 400, "invalid_request");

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
            && (row as Record<string, unknown>).status === "open"
            && (row as Record<string, unknown>).currency === "KES",
        ) as Record<string, unknown> | undefined;
        invoice = open || null;
      }
      if (!invoice) {
        const result = await subscribe({
          userId: user.userId, planSlug: body.planSlug!, applicationId: body.applicationId || null,
          currency: "KES", actor: user.userId,
        });
        if (!result.invoice) return jsonError("This plan does not require payment.", 400, "invalid_request");
        invoice = result.invoice as Record<string, unknown>;
        subscriptionId = result.subscription.id;
      }
    }

    if (String(invoice.currency) !== "KES") {
      return jsonError("M-Pesa can only pay KES invoices. Generate a KES invoice or pay by card.", 400, "invalid_request");
    }
    const amountCents = Number(invoice.total_cents) - Number(invoice.amount_paid_cents || 0);
    if (invoice.status !== "open" || amountCents <= 0) {
      return jsonError("This invoice is not open for payment.", 400, "invalid_request");
    }
    const amountKes = Math.ceil(amountCents / 100);

    const stk = await mpesaStkPush({
      phone,
      amountKes,
      accountReference: String(invoice.number || "IANTECHAI"),
      description: "IAN TECH AI",
    });
    const paymentId = await recordPendingPayment({
      userId: user.userId,
      invoiceId: String(invoice.id),
      subscriptionId,
      provider: "mpesa",
      checkoutRequestId: stk.checkoutRequestId,
      merchantRequestId: stk.merchantRequestId,
      amountCents: amountKes * 100,
      currency: "KES",
      phoneMasked: maskPhone(phone),
      metadata: { invoiceNumber: String(invoice.number || "") },
    });
    return NextResponse.json(
      {
        data: {
          paymentId,
          invoiceId: invoice.id,
          checkoutRequestId: stk.checkoutRequestId,
          message: stk.customerMessage,
        },
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof PaymentNotConfiguredError) return jsonError(error.message, 503, error.code);
    return jsonError(error instanceof Error ? error.message : "M-Pesa checkout failed.", 400, "invalid_request");
  }
}
