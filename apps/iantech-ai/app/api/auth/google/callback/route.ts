import { NextRequest, NextResponse } from "next/server";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { createAppSession } from "@/lib/auth";

export const runtime = "nodejs";
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code") || "";
  const state = request.nextUrl.searchParams.get("state") || "";
  const expectedState = request.cookies.get("itai_google_state")?.value || "";
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const origin = process.env.APP_PUBLIC_ORIGIN?.trim().replace(/\/$/, "") || request.nextUrl.origin;
  const redirectUri = `${origin}/api/auth/google/callback`;
  if (!code || !state || !expectedState || state !== expectedState) return NextResponse.redirect(new URL("/login?error=google_state", request.url));
  if (!clientId || !clientSecret) return NextResponse.redirect(new URL("/login?error=google_unavailable", request.url));
  try {
    const body = new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" });
    const exchange = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(12_000) });
    if (!exchange.ok) return NextResponse.redirect(new URL("/login?error=google_exchange", request.url));
    const tokens = await exchange.json() as { id_token?: string };
    if (!tokens.id_token) return NextResponse.redirect(new URL("/login?error=google_exchange", request.url));
    const verified = await jwtVerify(tokens.id_token, googleKeys, { issuer: ["https://accounts.google.com", "accounts.google.com"], audience: clientId });
    const payload = verified.payload;
    if (payload.email_verified !== true || typeof payload.sub !== "string" || typeof payload.email !== "string") return NextResponse.redirect(new URL("/login?error=google_identity", request.url));
    const session = await createAppSession({ openId: `google:${payload.sub}`, email: payload.email, name: typeof payload.name === "string" ? payload.name : payload.email });
    const response = NextResponse.redirect(new URL("/", request.url));
    response.cookies.set("itai_google_state", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth/google", maxAge: 0 });
    response.cookies.set("webdev_app_session", session, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 43_200 });
    return response;
  } catch {
    return NextResponse.redirect(new URL("/login?error=google_failed", request.url));
  }
}
