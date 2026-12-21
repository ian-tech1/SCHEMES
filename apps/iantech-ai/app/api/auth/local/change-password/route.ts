import { NextResponse } from "next/server";
import { z } from "zod";
import { createAppSession, isResponse, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { changeLocalPassword } from "@/lib/local-auth";

export const runtime = "nodejs";
const schema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(12).max(256),
}).strict();

/**
 * Signed-in password change. Other sessions are revoked (session_version
 * bump); this response re-issues the caller's session cookie.
 */
export async function POST(request: Request) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  try {
    const body = schema.parse(await request.json());
    if (body.currentPassword === body.newPassword) {
      return NextResponse.json({ error: { message: "New password must differ from the current password.", code: "invalid_request" } }, { status: 400 });
    }
    await changeLocalPassword(user.userId, body.currentPassword, body.newPassword);
    await audit("auth.password_changed", user.userId, "user", user.userId).catch(() => undefined);
    const session = await createAppSession({ openId: user.userId, email: user.email, name: user.displayName });
    const response = NextResponse.json({ ok: true, message: "Password changed. Other signed-in sessions have been signed out." });
    response.cookies.set("webdev_app_session", session, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 43_200 });
    return response;
  } catch (error) {
    const code = (error as { code?: string }).code;
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : "Password change failed.", code: code || "invalid_request" } },
      { status: code === "wrong_password" ? 403 : 400 },
    );
  }
}
