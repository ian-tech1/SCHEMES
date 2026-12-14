import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) return NextResponse.json({ error: { message: "Google sign-in is not configured." } }, { status: 503 });
  const origin = process.env.APP_PUBLIC_ORIGIN?.trim().replace(/\/$/, "") || new URL(request.url).origin;
  const redirectUri = `${origin}/api/auth/google/callback`;
  const state = randomBytes(32).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("access_type", "online");
  url.searchParams.set("prompt", "select_account");
  const response = NextResponse.redirect(url);
  response.cookies.set("itai_google_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth/google", maxAge: 600 });
  return response;
}
