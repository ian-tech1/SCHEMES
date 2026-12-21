import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { parseStripeEvent, paymentReadiness, verifyStripeSignature, type StripeEvent } from "@/lib/billing/payments";
import { failPayment, settlePayment } from "@/lib/billing/service";

export const runtime = "nodejs";

/**
 * Stripe webhook. Public endpoint authenticated by the Stripe signature
 * (STRIPE_WEBHOOK_SECRET) over the raw body. Settlement is idempotent, so
 * Stripe retries/replays are safe.
 */
export async function POST(request: NextRequest) {
  const readiness = paymentReadiness().stripe;
  if (!readiness.configured) {
    return jsonError(
      `Stripe payments are not configured. Missing environment variables: ${readiness.missing.join(", ")}.`,
      503,
      "payment_not_configured",
    );
  }
  const payload = await request.text();
  const signature = request.headers.get("stripe-signature");
  const valid = verifyStripeSignature({
    payload,
    signatureHeader: signature,
    secret: process.env.STRIPE_WEBHOOK_SECRET!.trim(),
  });
  if (!valid) return jsonError("Invalid Stripe webhook signature.", 400, "invalid_signature");

  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return jsonError("Webhook body must be valid JSON.", 400, "invalid_request");
  }
  const parsed = parseStripeEvent(event);
  try {
    if (parsed.kind === "checkout_completed" || parsed.kind === "payment_succeeded") {
      const result = await settlePayment({
        paymentId: parsed.metadata.payment_id || undefined,
        provider: "stripe",
        providerRef: parsed.providerRef || undefined,
        amountCents: parsed.amountCents > 0 ? parsed.amountCents : undefined,
        currency: parsed.currency,
      });
      return NextResponse.json({ received: true, settled: result.settled });
    }
    if (parsed.kind === "payment_failed") {
      await failPayment({ provider: "stripe", providerRef: parsed.providerRef, reason: "Stripe payment failed." });
    }
    return NextResponse.json({ received: true, ignored: parsed.kind === "ignored" });
  } catch {
    // Non-2xx makes Stripe retry; settlement is idempotent.
    return jsonError("Webhook processing failed; please retry.", 500, "webhook_error");
  }
}
