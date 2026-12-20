import { NextResponse } from "next/server";
import { isCrossSiteRequest } from "@/lib/http";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (isCrossSiteRequest(request)) return NextResponse.json({ error: { message: "Cross-site requests are not allowed." } }, { status: 403 });
  const response = NextResponse.redirect(new URL("/login", request.url), { status: 303 });
  response.cookies.set("webdev_app_session", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  response.cookies.set("itai_oauth_nonce", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth", maxAge: 0 });
  return response;
}
