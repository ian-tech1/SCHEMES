import { NextResponse } from "next/server";
import { z } from "zod";
import { localSession } from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) }).strict();

const attempts = new Map<string, { count: number; windowStart: number }>();
function rateLimited(request: Request, email: string): boolean {
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const key = `${ip}:${email.toLowerCase()}`;
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || now - entry.windowStart > 15 * 60_000) { attempts.set(key, { count: 1, windowStart: now }); return false; }
  entry.count += 1;
  if (attempts.size > 10_000) attempts.clear();
  return entry.count > 10;
}

export async function POST(request: Request) {
  try {
    const body = schema.parse(await request.json());
    if (rateLimited(request, body.email)) return NextResponse.json({ error: { message: "Too many sign-in attempts. Try again in 15 minutes." } }, { status: 429, headers: { "retry-after": "900" } });
    const session = await localSession(body.email, body.password);
    if (!session) return NextResponse.json({ error: { message: "Email or password is incorrect." } }, { status: 401 });
    const response = NextResponse.json({ ok: true });
    response.cookies.set("webdev_app_session", session, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 43_200 });
    return response;
  } catch (error) {
    return NextResponse.json({ error: { message: error instanceof Error ? error.message : "Invalid login request." } }, { status: 400 });
  }
}
