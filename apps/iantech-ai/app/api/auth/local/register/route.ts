import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, createAppSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isCrossSiteRequest } from "@/lib/http";
import {
  checkAuthThrottle, publicOrigin, recordAuthAttempt, registerLocalUser,
  registrationEnabled, sendVerificationEmail, smtpConfigured,
} from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({
  email: z.string().email().max(254),
  displayName: z.string().min(2).max(160),
  password: z.string().min(12).max(256),
}).strict();

/**
 * Self-service registration (role `user`). Disable with
 * ALLOW_REGISTRATION=false. Answers generically when the email already has
 * an account. A verification email is sent when SMTP is configured
 * (SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/MAIL_FROM); otherwise the
 * response honestly reports `emailDelivery:"not_configured"` and the
 * account works unverified until an admin verifies it from Users.
 */
export async function POST(request: Request) {
  if (isCrossSiteRequest(request)) {
    return NextResponse.json({ error: { message: "Cross-site requests are not allowed.", code: "csrf_blocked" } }, { status: 403 });
  }
  if (!registrationEnabled()) {
    return NextResponse.json({ error: { message: "Registration is closed on this instance.", code: "registration_closed" } }, { status: 403 });
  }
  const ip = clientIp(request);
  let email = "";
  try {
    const body = schema.parse(await request.json());
    email = body.email;
    const throttle = await checkAuthThrottle("register", email, ip);
    if (throttle.limited) {
      return NextResponse.json(
        { error: { message: "Too many registration attempts. Try again later.", code: "rate_limited" } },
        { status: 429, headers: { "retry-after": String(throttle.retryAfterSeconds) } },
      );
    }
    const account = await registerLocalUser(body);
    await recordAuthAttempt("register", email, ip, account.created);
    if (!account.created) {
      return NextResponse.json({
        ok: true,
        message: "If this email can be registered, your account is ready. Try signing in, or use password reset if you already have an account.",
        emailDelivery: smtpConfigured() ? "sent" : "not_configured",
      }, { status: 202 });
    }
    const origin = publicOrigin(new URL(request.url).origin);
    const { delivery } = await sendVerificationEmail(account, origin, ip).catch(() => ({ delivery: "failed" as const }));
    await audit("auth.registered", account.userId, "user", account.userId, { emailDelivery: delivery }).catch(() => undefined);
    const session = await createAppSession({ openId: account.userId, email: account.email, name: account.displayName });
    const response = NextResponse.json({
      ok: true,
      emailVerified: false,
      emailDelivery: delivery,
      message: delivery === "sent"
        ? "Account created. Check your inbox to verify your email address."
        : delivery === "not_configured"
          ? "Account created. Email delivery is not configured on this instance, so no verification email was sent; an administrator can verify your account."
          : "Account created, but the verification email could not be sent. You can resend it from your account page.",
    }, { status: 201 });
    response.cookies.set("webdev_app_session", session, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 43_200 });
    return response;
  } catch (error) {
    if (email) await recordAuthAttempt("register", email, ip, false).catch(() => undefined);
    const code = (error as { code?: string }).code;
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : "Registration failed.", code: code || "invalid_request" } },
      { status: code === "registration_closed" ? 403 : 400 },
    );
  }
}
