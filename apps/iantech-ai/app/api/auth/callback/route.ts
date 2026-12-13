import { NextRequest, NextResponse } from "next/server";
import { createAppSession } from "@/lib/auth";

export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code") || "";
  const state = request.nextUrl.searchParams.get("state") || "";
  const expectedNonce = request.cookies.get("itai_oauth_nonce")?.value || "";
  if (!code || !state || !expectedNonce) return NextResponse.redirect(new URL("/login?error=oauth_state", request.url));
  let stateData: { nonce: string; redirectUri: string };
  try { stateData = JSON.parse(Buffer.from(state, "base64url").toString("utf8")); } catch { return NextResponse.redirect(new URL("/login?error=oauth_state", request.url)); }
  const origin = process.env.APP_PUBLIC_ORIGIN?.trim().replace(/\/$/, "") || request.nextUrl.origin;
  const expectedRedirect = `${origin}/api/auth/callback`;
  if (stateData.nonce !== expectedNonce || stateData.redirectUri !== expectedRedirect) return NextResponse.redirect(new URL("/login?error=oauth_state", request.url));
  const apiBase = process.env.MANUS_OAUTH_API_URL?.trim();
  const projectId = process.env.MANUS_PROJECT_ID?.trim();
  if (!apiBase || !projectId) return NextResponse.redirect(new URL("/login?error=oauth_unavailable", request.url));
  try {
    const exchange = await fetch(`${apiBase.replace(/\/$/, "")}/webdev.v1.WebDevAuthPublicService/ExchangeToken`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId: projectId, grantType: "authorization_code", code, redirectUri: expectedRedirect }), signal: AbortSignal.timeout(12_000) });
    if (!exchange.ok) return NextResponse.redirect(new URL("/login?error=oauth_exchange", request.url));
    const tokens = await exchange.json() as { accessToken?: string };
    if (!tokens.accessToken) return NextResponse.redirect(new URL("/login?error=oauth_exchange", request.url));
    const info = await fetch(`${apiBase.replace(/\/$/, "")}/webdev.v1.WebDevAuthPublicService/GetUserInfo`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ accessToken: tokens.accessToken }), signal: AbortSignal.timeout(12_000) });
    if (!info.ok) return NextResponse.redirect(new URL("/login?error=oauth_identity", request.url));
    const identity = await info.json() as { openId?: string; name?: string; email?: string };
    const session = await createAppSession(identity);
    const response = NextResponse.redirect(new URL("/", request.url));
    response.cookies.set("itai_oauth_nonce", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth", maxAge: 0 });
    response.cookies.set("webdev_app_session", session, { httpOnly: true, secure: true, sameSite: "none", path: "/", maxAge: 43_200 });
    return response;
  } catch {
    return NextResponse.redirect(new URL("/login?error=oauth_failed", request.url));
  }
}
