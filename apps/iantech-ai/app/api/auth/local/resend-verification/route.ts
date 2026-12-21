import { NextResponse } from "next/server";
import { clientIp, isResponse, requireUser } from "@/lib/auth";
import { checkAuthThrottle, publicOrigin, recordAuthAttempt, sendVerificationEmail } from "@/lib/local-auth";

export const runtime = "nodejs";

/** Resend the verification email for the signed-in user. */
export async function POST(request: Request) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  if (user.emailVerified) return NextResponse.json({ ok: true, emailVerified: true, emailDelivery: "already_verified" });
  if (!user.email) {
    return NextResponse.json({ error: { message: "Your account has no email address to verify.", code: "no_email" } }, { status: 400 });
  }
  const ip = clientIp(request);
  const throttle = await checkAuthThrottle("verify_email", user.email, ip);
  if (throttle.limited) {
    return NextResponse.json(
      { error: { message: "Too many verification emails requested. Try again later.", code: "rate_limited" } },
      { status: 429, headers: { "retry-after": String(throttle.retryAfterSeconds) } },
    );
  }
  const origin = publicOrigin(new URL(request.url).origin);
  const { delivery } = await sendVerificationEmail(
    { userId: user.userId, email: user.email, displayName: user.displayName }, origin, ip,
  ).catch(() => ({ delivery: "failed" as const }));
  await recordAuthAttempt("verify_email", user.email, ip, delivery === "sent");
  return NextResponse.json({
    ok: true,
    emailVerified: false,
    emailDelivery: delivery,
    message: delivery === "sent"
      ? "Verification email sent. Check your inbox."
      : delivery === "not_configured"
        ? "Email delivery is not configured on this instance (SMTP_HOST/SMTP_USER/SMTP_PASS/MAIL_FROM), so no email was sent. Ask an administrator to verify your account."
        : "The verification email could not be sent. Try again later.",
  });
}
