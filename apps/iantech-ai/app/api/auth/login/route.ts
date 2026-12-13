import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";

export const runtime = "nodejs";
export async function GET(request: Request) {
  const portal = process.env.MANUS_OAUTH_PORTAL_URL?.trim();
  const projectId = process.env.MANUS_PROJECT_ID?.trim();
  if (!portal || !projectId) return NextResponse.json({ error: { message: "Manus OAuth is not configured in this environment." } }, { status: 503 });
  const origin = process.env.APP_PUBLIC_ORIGIN?.trim().replace(/\/$/, "") || new URL(request.url).origin;
  const redirectUri = `${origin}/api/auth/callback`;
  const nonce = randomBytes(24).toString("base64url");
  const state = Buffer.from(JSON.stringify({ nonce, redirectUri })).toString("base64url");
  const url = new URL(`${portal.replace(/\/$/, "")}/app-auth`);
  url.searchParams.set("appId", projectId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("responseType", "code");
  const response = NextResponse.redirect(url);
  response.cookies.set("itai_oauth_nonce", nonce, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth", maxAge: 600 });
  return response;
}
