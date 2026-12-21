import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Payment-provider readiness + wire helpers for Stripe and M-Pesa Daraja.
 *
 * Nothing here fabricates state: a provider is usable only when every env
 * name it needs is present; otherwise callers return an honest
 * 503 `payment_not_configured`. No SDK dependencies — plain HTTPS calls.
 *
 * Env names (values are never read into logs/responses):
 *   Stripe:  STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
 *            optional STRIPE_SUCCESS_URL, STRIPE_CANCEL_URL, APP_PUBLIC_ORIGIN
 *   M-Pesa:  MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE,
 *            MPESA_PASSKEY, MPESA_CALLBACK_URL
 *            optional MPESA_ENV ("sandbox" | "production", default production),
 *            MPESA_TRANSACTION_TYPE (default CustomerPayBillOnline)
 */

export type ProviderReadiness = {
  stripe: { configured: boolean; missing: string[] };
  mpesa: { configured: boolean; missing: string[] };
};

const STRIPE_REQUIRED = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] as const;
const MPESA_REQUIRED = [
  "MPESA_CONSUMER_KEY",
  "MPESA_CONSUMER_SECRET",
  "MPESA_SHORTCODE",
  "MPESA_PASSKEY",
  "MPESA_CALLBACK_URL",
] as const;

function missingEnv(names: readonly string[], env: Record<string, string | undefined>): string[] {
  return names.filter((name) => !env[name]?.trim());
}

export function paymentReadiness(env: Record<string, string | undefined> = process.env): ProviderReadiness {
  const stripeMissing = missingEnv(STRIPE_REQUIRED, env);
  const mpesaMissing = missingEnv(MPESA_REQUIRED, env);
  return {
    stripe: { configured: stripeMissing.length === 0, missing: stripeMissing },
    mpesa: { configured: mpesaMissing.length === 0, missing: mpesaMissing },
  };
}

export class PaymentNotConfiguredError extends Error {
  readonly code = "payment_not_configured";
  readonly status = 503;
  constructor(provider: string, missing: string[]) {
    super(`${provider} payments are not configured. Missing environment variables: ${missing.join(", ")}.`);
    this.name = "PaymentNotConfiguredError";
  }
}

// ---------------------------------------------------------------------------
// Stripe
// ---------------------------------------------------------------------------

/**
 * Verify a Stripe webhook signature header (`t=...,v1=...`) against the raw
 * body. Constant-time compare, 5-minute timestamp tolerance by default.
 */
export function verifyStripeSignature(input: {
  payload: string;
  signatureHeader: string | null;
  secret: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): boolean {
  if (!input.signatureHeader || !input.secret) return false;
  let timestamp = "";
  const signatures: string[] = [];
  for (const part of input.signatureHeader.split(",")) {
    const [key, value] = part.split("=", 2);
    if (key?.trim() === "t") timestamp = value?.trim() || "";
    if (key?.trim() === "v1" && value) signatures.push(value.trim());
  }
  if (!timestamp || signatures.length === 0) return false;
  const tolerance = input.toleranceSeconds ?? 300;
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(Number(timestamp)) || Math.abs(now - Number(timestamp)) > tolerance) return false;
  const expected = createHmac("sha256", input.secret).update(`${timestamp}.${input.payload}`, "utf8").digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  return signatures.some((signature) => {
    const candidate = Buffer.from(signature, "utf8");
    return candidate.length === expectedBuf.length && timingSafeEqual(candidate, expectedBuf);
  });
}

export type StripeCheckoutInput = {
  amountCents: number;
  currency: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  customerEmail?: string;
};

/** Form body for POST /v1/checkout/sessions (pure, unit-testable). */
export function stripeCheckoutForm(input: StripeCheckoutInput): URLSearchParams {
  const form = new URLSearchParams();
  form.set("mode", "payment");
  form.set("success_url", input.successUrl);
  form.set("cancel_url", input.cancelUrl);
  form.set("line_items[0][quantity]", "1");
  form.set("line_items[0][price_data][currency]", input.currency.toLowerCase());
  form.set("line_items[0][price_data][unit_amount]", String(Math.round(input.amountCents)));
  form.set("line_items[0][price_data][product_data][name]", input.description.slice(0, 250));
  if (input.customerEmail) form.set("customer_email", input.customerEmail);
  for (const [key, value] of Object.entries(input.metadata)) {
    form.set(`metadata[${key}]`, value.slice(0, 500));
    form.set(`payment_intent_data[metadata][${key}]`, value.slice(0, 500));
  }
  return form;
}

export async function createStripeCheckoutSession(
  input: StripeCheckoutInput,
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<{ id: string; url: string }> {
  const readiness = paymentReadiness(env).stripe;
  if (!readiness.configured) throw new PaymentNotConfiguredError("Stripe", readiness.missing);
  const response = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY!.trim()}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: stripeCheckoutForm(input).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => ({}))) as { id?: string; url?: string; error?: { message?: string } };
  if (!response.ok || !body.id || !body.url) {
    throw new Error(body.error?.message || `Stripe checkout failed (HTTP ${response.status}).`);
  }
  return { id: body.id, url: body.url };
}

export type StripeEvent = {
  id?: string;
  type?: string;
  data?: { object?: Record<string, unknown> };
};

/** Extract the fields we act on from a verified Stripe event (pure). */
export function parseStripeEvent(event: StripeEvent): {
  kind: "checkout_completed" | "payment_succeeded" | "payment_failed" | "ignored";
  providerRef: string;
  amountCents: number;
  currency: string;
  metadata: Record<string, string>;
} {
  const object = event.data?.object || {};
  const metadata: Record<string, string> = {};
  if (object.metadata && typeof object.metadata === "object") {
    for (const [key, value] of Object.entries(object.metadata as Record<string, unknown>)) {
      metadata[key] = String(value);
    }
  }
  const amount = Number(object.amount_total ?? object.amount_received ?? object.amount ?? 0);
  const base = {
    providerRef: String(object.payment_intent || object.id || ""),
    amountCents: Number.isFinite(amount) ? Math.round(amount) : 0,
    currency: String(object.currency || "usd").toUpperCase(),
    metadata,
  };
  if (event.type === "checkout.session.completed") {
    const paid = object.payment_status === "paid" || object.payment_status === undefined;
    return { kind: paid ? "checkout_completed" : "ignored", ...base };
  }
  if (event.type === "payment_intent.succeeded") return { kind: "payment_succeeded", ...base };
  if (event.type === "payment_intent.payment_failed") return { kind: "payment_failed", ...base };
  return { kind: "ignored", ...base };
}

// ---------------------------------------------------------------------------
// M-Pesa Daraja (STK Push)
// ---------------------------------------------------------------------------

/** Normalize a Kenyan phone number to Daraja's 2547XXXXXXXX / 2541XXXXXXXX. */
export function normalizeMpesaPhone(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, "");
  let normalized = "";
  if (/^254[17]\d{8}$/.test(digits)) normalized = digits;
  else if (/^0[17]\d{8}$/.test(digits)) normalized = `254${digits.slice(1)}`;
  else if (/^[17]\d{8}$/.test(digits)) normalized = `254${digits}`;
  else return null;
  return normalized;
}

export function maskPhone(phone: string): string {
  if (phone.length < 7) return "***";
  return `${phone.slice(0, 6)}***${phone.slice(-3)}`;
}

/** Daraja timestamp: YYYYMMDDHHmmss in Africa/Nairobi time. */
export function mpesaTimestamp(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "00";
  return `${get("year")}${get("month")}${get("day")}${get("hour")}${get("minute")}${get("second")}`;
}

/** STK password = base64(shortcode + passkey + timestamp). */
export function mpesaStkPassword(shortcode: string, passkey: string, timestamp: string): string {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`, "utf8").toString("base64");
}

function mpesaBaseUrl(env: Record<string, string | undefined>): string {
  return (env.MPESA_ENV || "production").trim().toLowerCase() === "sandbox"
    ? "https://sandbox.safaricom.co.ke"
    : "https://api.safaricom.co.ke";
}

export async function mpesaAccessToken(
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<string> {
  const readiness = paymentReadiness(env).mpesa;
  if (!readiness.configured) throw new PaymentNotConfiguredError("M-Pesa", readiness.missing);
  const credentials = Buffer.from(
    `${env.MPESA_CONSUMER_KEY!.trim()}:${env.MPESA_CONSUMER_SECRET!.trim()}`,
    "utf8",
  ).toString("base64");
  const response = await fetchImpl(`${mpesaBaseUrl(env)}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { authorization: `Basic ${credentials}` },
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: string };
  if (!response.ok || !body.access_token) throw new Error(`M-Pesa authentication failed (HTTP ${response.status}).`);
  return body.access_token;
}

export type MpesaStkResult = {
  merchantRequestId: string;
  checkoutRequestId: string;
  customerMessage: string;
};

export async function mpesaStkPush(
  input: { phone: string; amountKes: number; accountReference: string; description: string },
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<MpesaStkResult> {
  const readiness = paymentReadiness(env).mpesa;
  if (!readiness.configured) throw new PaymentNotConfiguredError("M-Pesa", readiness.missing);
  const phone = normalizeMpesaPhone(input.phone);
  if (!phone) throw new Error("Enter a valid Kenyan M-Pesa phone number (e.g. 07XXXXXXXX).");
  const amount = Math.round(input.amountKes);
  if (!Number.isFinite(amount) || amount < 1) throw new Error("M-Pesa amount must be at least KES 1.");
  const shortcode = env.MPESA_SHORTCODE!.trim();
  const timestamp = mpesaTimestamp();
  const token = await mpesaAccessToken(fetchImpl, env);
  const response = await fetchImpl(`${mpesaBaseUrl(env)}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: mpesaStkPassword(shortcode, env.MPESA_PASSKEY!.trim(), timestamp),
      Timestamp: timestamp,
      TransactionType: env.MPESA_TRANSACTION_TYPE?.trim() || "CustomerPayBillOnline",
      Amount: amount,
      PartyA: phone,
      PartyB: shortcode,
      PhoneNumber: phone,
      CallBackURL: env.MPESA_CALLBACK_URL!.trim(),
      AccountReference: input.accountReference.slice(0, 12),
      TransactionDesc: input.description.slice(0, 13),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await response.json().catch(() => ({}))) as {
    MerchantRequestID?: string; CheckoutRequestID?: string; CustomerMessage?: string;
    ResponseCode?: string; errorMessage?: string; ResponseDescription?: string;
  };
  if (!response.ok || body.ResponseCode !== "0" || !body.CheckoutRequestID) {
    throw new Error(body.errorMessage || body.ResponseDescription || `M-Pesa STK push failed (HTTP ${response.status}).`);
  }
  return {
    merchantRequestId: body.MerchantRequestID || "",
    checkoutRequestId: body.CheckoutRequestID,
    customerMessage: body.CustomerMessage || "Check your phone to complete the M-Pesa payment.",
  };
}

export type MpesaCallback = {
  merchantRequestId: string;
  checkoutRequestId: string;
  resultCode: number;
  resultDesc: string;
  amountKes: number | null;
  receipt: string;
  phone: string;
};

/** Parse a Daraja STK callback body (pure). Returns null when malformed. */
export function parseMpesaCallback(body: unknown): MpesaCallback | null {
  const stk = (body as { Body?: { stkCallback?: Record<string, unknown> } })?.Body?.stkCallback;
  if (!stk || typeof stk !== "object") return null;
  const items = (stk.CallbackMetadata as { Item?: { Name?: string; Value?: unknown }[] } | undefined)?.Item || [];
  const item = (name: string) => items.find((entry) => entry.Name === name)?.Value;
  const amount = item("Amount");
  return {
    merchantRequestId: String(stk.MerchantRequestID || ""),
    checkoutRequestId: String(stk.CheckoutRequestID || ""),
    resultCode: Number(stk.ResultCode ?? -1),
    resultDesc: String(stk.ResultDesc || ""),
    amountKes: amount == null ? null : Number(amount),
    receipt: String(item("MpesaReceiptNumber") || ""),
    phone: String(item("PhoneNumber") || ""),
  };
}
