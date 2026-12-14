import { NextResponse } from "next/server";
import { z } from "zod";
import { createLocalAdmin, localAdminSetupAvailable, oauthConfigured } from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({ email: z.string().email().max(254), displayName: z.string().min(2).max(160), password: z.string().min(12).max(256), setupSecret: z.string().min(24).max(256) }).strict();

export async function GET() {
  try {
    return NextResponse.json({ oauthConfigured: oauthConfigured(), bootstrapAvailable: await localAdminSetupAvailable() });
  } catch {
    return NextResponse.json({ error: { message: "Could not check setup status." } }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const body = schema.parse(await request.json());
    const identity = await createLocalAdmin(body);
    const { createAppSession } = await import("@/lib/auth");
    const session = await createAppSession(identity);
    const response = NextResponse.json({ ok: true });
    response.cookies.set("webdev_app_session", session, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 43_200 });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Administrator setup failed.";
    const status = /already exists|incorrect|configured/.test(message) ? 403 : 400;
    return NextResponse.json({ error: { message } }, { status });
  }
}
