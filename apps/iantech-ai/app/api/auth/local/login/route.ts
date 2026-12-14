import { NextResponse } from "next/server";
import { z } from "zod";
import { localSession } from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) }).strict();

export async function POST(request: Request) {
  try {
    const body = schema.parse(await request.json());
    const session = await localSession(body.email, body.password);
    if (!session) return NextResponse.json({ error: { message: "Email or password is incorrect." } }, { status: 401 });
    const response = NextResponse.json({ ok: true });
    response.cookies.set("webdev_app_session", session, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 43_200 });
    return response;
  } catch (error) {
    return NextResponse.json({ error: { message: error instanceof Error ? error.message : "Invalid login request." } }, { status: 400 });
  }
}
