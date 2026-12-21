import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isCrossSiteRequest } from "@/lib/http";
import { checkAuthThrottle, recordAuthAttempt, verifyEmailWithToken } from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({ token: z.string().min(20).max(200) }).strict();

/** Consume an email-verification token (POST so tokens stay out of logs). */
export async function POST(request: Request) {
  if (isCrossSiteRequest(request)) {
    return NextResponse.json({ error: { message: "Cross-site requests are not allowed.", code: "csrf_blocked" } }, { status: 403 });
  }
  const ip = clientIp(request);
  try {
    const body = schema.parse(await request.json());
    const throttle = await checkAuthThrottle("verify_email", "", ip);
    if (throttle.limited) {
      return NextResponse.json(
        { error: { message: "Too many verification attempts. Try again later.", code: "rate_limited" } },
        { status: 429, headers: { "retry-after": String(throttle.retryAfterSeconds) } },
      );
    }
    const verified = await verifyEmailWithToken(body.token);
    await recordAuthAttempt("verify_email", "", ip, verified);
    if (!verified) {
      return NextResponse.json(
        { error: { message: "This verification link is invalid, expired or already used. Request a new one from your account page.", code: "invalid_token" } },
        { status: 400 },
      );
    }
    await audit("auth.email_verified", null, "user", "").catch(() => undefined);
    return NextResponse.json({ ok: true, emailVerified: true });
  } catch (error) {
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : "Verification failed.", code: "invalid_request" } },
      { status: 400 },
    );
  }
}
