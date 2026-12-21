import { NextResponse } from "next/server";
import { userFromRequest } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isCrossSiteRequest } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (isCrossSiteRequest(request)) return NextResponse.json({ error: { message: "Cross-site requests are not allowed." } }, { status: 403 });
  const user = await userFromRequest(request).catch(() => null);
  if (user) await audit("auth.logout", user.userId, "user", user.userId).catch(() => undefined);
  const response = NextResponse.redirect(new URL("/login", request.url), { status: 303 });
  response.cookies.set("webdev_app_session", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  response.cookies.set("itai_oauth_nonce", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth", maxAge: 0 });
  response.cookies.set("itai_google_state", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth/google", maxAge: 0 });
  return response;
}
