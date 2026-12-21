import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isCrossSiteRequest } from "@/lib/http";
import { checkAuthThrottle, recordAuthAttempt, resetPasswordWithToken } from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(12).max(256),
}).strict();

/** Consume a password-reset token. Revokes all existing sessions. */
export async function POST(request: Request) {
  if (isCrossSiteRequest(request)) {
    return NextResponse.json({ error: { message: "Cross-site requests are not allowed.", code: "csrf_blocked" } }, { status: 403 });
  }
  const ip = clientIp(request);
  try {
    const body = schema.parse(await request.json());
    const throttle = await checkAuthThrottle("password_reset", "", ip);
    if (throttle.limited) {
      return NextResponse.json(
        { error: { message: "Too many password-reset attempts. Try again later.", code: "rate_limited" } },
        { status: 429, headers: { "retry-after": String(throttle.retryAfterSeconds) } },
      );
    }
    const reset = await resetPasswordWithToken(body.token, body.password);
    await recordAuthAttempt("password_reset", "", ip, reset);
    if (!reset) {
      return NextResponse.json(
        { error: { message: "This reset link is invalid, expired or already used. Request a new one.", code: "invalid_token" } },
        { status: 400 },
      );
    }
    await audit("auth.password_reset", null, "user", "").catch(() => undefined);
    return NextResponse.json({ ok: true, message: "Password updated. Sign in with your new password." });
  } catch (error) {
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : "Password reset failed.", code: "invalid_request" } },
      { status: 400 },
    );
  }
}
