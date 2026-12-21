import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isCrossSiteRequest } from "@/lib/http";
import {
  checkAuthThrottle, createLocalAdmin, localAdminSetupAvailable, oauthConfigured,
  recordAuthAttempt, registrationEnabled, smtpConfigured,
} from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({ email: z.string().email().max(254), displayName: z.string().min(2).max(160), password: z.string().min(12).max(256), setupSecret: z.string().min(24).max(256) }).strict();

export async function GET() {
  try {
    return NextResponse.json({
      oauthConfigured: oauthConfigured(),
      bootstrapAvailable: await localAdminSetupAvailable(),
      registrationEnabled: registrationEnabled(),
      emailDeliveryConfigured: smtpConfigured(),
    });
  } catch {
    return NextResponse.json({ error: { message: "Could not check setup status." } }, { status: 503 });
  }
}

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
        { error: { message: "Too many setup attempts. Try again later.", code: "rate_limited" } },
        { status: 429, headers: { "retry-after": String(throttle.retryAfterSeconds) } },
      );
    }
    const identity = await createLocalAdmin(body);
    const { createAppSession } = await import("@/lib/auth");
    const session = await createAppSession(identity);
    await recordAuthAttempt("login", email, ip, true);
    await audit("admin.bootstrap_completed", identity.openId, "user", identity.openId, { method: "local" }).catch(() => undefined);
    const response = NextResponse.json({ ok: true });
    response.cookies.set("webdev_app_session", session, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 43_200 });
    return response;
  } catch (error) {
    if (email) await recordAuthAttempt("login", email, ip, false).catch(() => undefined);
    const message = error instanceof Error ? error.message : "Administrator setup failed.";
    const status = /already exists|incorrect|configured/.test(message) ? 403 : 400;
    return NextResponse.json({ error: { message } }, { status });
  }
}
