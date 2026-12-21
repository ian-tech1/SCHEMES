import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, touchLastLogin, userFromRequest } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isCrossSiteRequest } from "@/lib/http";
import { checkAuthThrottle, localSession, recordAuthAttempt } from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) }).strict();

/**
 * Local sign-in with DB-backed throttling (auth_attempts, migration 0006;
 * in-memory fallback pre-migration): 10 failures / 15 min per email,
 * 30 / 15 min per IP, shared across serverless instances.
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
    const throttle = await checkAuthThrottle("login", email, ip);
    if (throttle.limited) {
      return NextResponse.json(
        { error: { message: "Too many sign-in attempts. Try again later.", code: "rate_limited" } },
        { status: 429, headers: { "retry-after": String(throttle.retryAfterSeconds) } },
      );
    }
    const session = await localSession(body.email, body.password);
    if (!session) {
      await recordAuthAttempt("login", email, ip, false);
      return NextResponse.json({ error: { message: "Email or password is incorrect.", code: "invalid_credentials" } }, { status: 401 });
    }
    await recordAuthAttempt("login", email, ip, true);
    const response = NextResponse.json({ ok: true });
    response.cookies.set("webdev_app_session", session, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 43_200 });
    const user = await userFromRequest(new Request(request.url, { headers: { cookie: `webdev_app_session=${session}` } })).catch(() => null);
    if (user) {
      await touchLastLogin(user.userId);
      await audit("auth.login", user.userId, "user", user.userId, { method: "local" }).catch(() => undefined);
    }
    return response;
  } catch (error) {
    if (email) await recordAuthAttempt("login", email, ip, false).catch(() => undefined);
    const code = (error as { code?: string }).code;
    const status = code === "account_suspended" ? 403 : 400;
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : "Invalid login request.", code: code || "invalid_request" } },
      { status },
    );
  }
}
