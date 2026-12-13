import { NextResponse } from "next/server";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const response = NextResponse.redirect(new URL("/login", request.url), { status: 303 });
  response.cookies.set("webdev_app_session", "", { httpOnly: true, secure: true, sameSite: "none", path: "/", maxAge: 0 });
  response.cookies.set("itai_oauth_nonce", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth", maxAge: 0 });
  return response;
}
