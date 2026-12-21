import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp } from "@/lib/auth";
import { isCrossSiteRequest } from "@/lib/http";
import {
  checkAuthThrottle, publicOrigin, recordAuthAttempt, requestPasswordReset, smtpConfigured,
} from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({ email: z.string().email().max(254) }).strict();

/**
 * Request a password-reset email. Always answers generically (no account
 * enumeration). When SMTP is not configured the response says so honestly
 * instead of pretending an email is on its way; an admin can then issue a
 * one-time reset link from the Users page.
 */
export async function POST(request: Request) {
  if (isCrossSiteRequest(request)) {
    return NextResponse.json({ error: { message: "Cross-site requests are not allowed.", code: "csrf_blocked" } }, { status: 403 });
  }
  const ip = clientIp(request);
  let email = "";
  try {
    const body = schema.parse(await request.json());
    email = body.email;
    const throttle = await checkAuthThrottle("password_reset", email, ip);
    if (throttle.limited) {
      return NextResponse.json(
        { error: { message: "Too many password-reset requests. Try again later.", code: "rate_limited" } },
        { status: 429, headers: { "retry-after": String(throttle.retryAfterSeconds) } },
      );
    }
    const origin = publicOrigin(new URL(request.url).origin);
    const { delivery } = await requestPasswordReset(email, origin, ip);
    await recordAuthAttempt("password_reset", email, ip, delivery === "sent");
    return NextResponse.json({
      ok: true,
      emailDelivery: smtpConfigured() ? "sent_if_account_exists" : "not_configured",
      message: smtpConfigured()
        ? "If an account exists for this email, a password-reset link has been sent. It is valid for 1 hour."
        : "Email delivery is not configured on this instance (SMTP_HOST/SMTP_USER/SMTP_PASS/MAIL_FROM), so no reset email can be sent. Ask an administrator to issue a one-time reset link from the Users page.",
    });
  } catch (error) {
    if (email) await recordAuthAttempt("password_reset", email, ip, false).catch(() => undefined);
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : "Invalid request.", code: "invalid_request" } },
      { status: 400 },
    );
  }
}
