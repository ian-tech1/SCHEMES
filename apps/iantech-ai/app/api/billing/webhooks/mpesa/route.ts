import { NextRequest, NextResponse } from "next/server";
import { rows } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { parseMpesaCallback, paymentReadiness } from "@/lib/billing/payments";
import { failPayment, settlePayment } from "@/lib/billing/service";

export const runtime = "nodejs";

/**
 * M-Pesa Daraja STK callback (MPESA_CALLBACK_URL points here).
 * Daraja does not sign callbacks, so a callback is only honoured when its
 * CheckoutRequestID matches a pending payment we initiated and the amount
 * matches that payment. Settlement is idempotent for Daraja retries.
 * Always acknowledges with ResultCode 0 once the callback is understood.
 */
export async function POST(request: NextRequest) {
  const readiness = paymentReadiness().mpesa;
  if (!readiness.configured) {
    return jsonError(
      `M-Pesa payments are not configured. Missing environment variables: ${readiness.missing.join(", ")}.`,
      503,
      "payment_not_configured",
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Callback body must be valid JSON.", 400, "invalid_request");
  }
  const callback = parseMpesaCallback(body);
  if (!callback || !callback.checkoutRequestId) {
    return jsonError("Unrecognised M-Pesa callback.", 400, "invalid_request");
  }

  const acknowledge = (note: string) =>
    NextResponse.json({ ResultCode: 0, ResultDesc: note });

  try {
    if (callback.resultCode !== 0) {
      await failPayment({
        provider: "mpesa",
        checkoutRequestId: callback.checkoutRequestId,
        reason: callback.resultDesc || `M-Pesa result code ${callback.resultCode}.`,
      });
      return acknowledge("Payment failure recorded.");
    }

    const [payment] = await rows<{ id: string; amount_cents: number; status: string }>(
      "SELECT id,amount_cents,status FROM payments WHERE provider='mpesa' AND checkout_request_id=? ORDER BY created_at DESC LIMIT 1",
      [callback.checkoutRequestId],
    );
    if (!payment) return acknowledge("No matching pending payment; ignored.");
    if (payment.status === "succeeded") return acknowledge("Already settled.");

    const paidCents = callback.amountKes == null ? null : Math.round(callback.amountKes * 100);
    if (paidCents == null || paidCents < Number(payment.amount_cents)) {
      await failPayment({
        provider: "mpesa",
        checkoutRequestId: callback.checkoutRequestId,
        reason: "Callback amount did not match the pending payment.",
      });
      return acknowledge("Amount mismatch recorded.");
    }

    await settlePayment({
      paymentId: payment.id,
      provider: "mpesa",
      checkoutRequestId: callback.checkoutRequestId,
      amountCents: paidCents,
      currency: "KES",
      receipt: callback.receipt || undefined,
    });
    return acknowledge("Payment settled.");
  } catch {
    return jsonError("Callback processing failed; please retry.", 500, "webhook_error");
  }
}
