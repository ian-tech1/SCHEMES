import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rows, withTransaction } from "@/lib/db";
import { audit } from "@/lib/audit";
import { userFromRequest } from "@/lib/auth";

export const runtime = "nodejs";
const schema = z.object({ setupSecret: z.string().min(24).max(256) }).strict();
function equalSecret(a: string, b: string) { const left = Buffer.from(a); const right = Buffer.from(b); return left.length === right.length && timingSafeEqual(left, right); }
export async function GET(request: NextRequest) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: { message: "Sign-in required.", code: "unauthorized" } }, { status: 401 });
  const [count] = await rows<{ admins: number }>("SELECT COUNT(*) AS admins FROM app_users WHERE role='admin'");
  return NextResponse.json({ user, bootstrapAvailable: Number(count?.admins || 0) === 0 });
}
export async function POST(request: NextRequest) {
  const { isCrossSiteRequest } = await import("@/lib/http");
  if (isCrossSiteRequest(request)) return NextResponse.json({ error: { message: "Cross-site requests are not allowed.", code: "csrf_blocked" } }, { status: 403 });
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: { message: "Sign-in required.", code: "unauthorized" } }, { status: 401 });
  const setupSecret = process.env.ADMIN_SETUP_SECRET?.trim();
  if (!setupSecret) return NextResponse.json({ error: { message: "Administrator bootstrap is not configured.", code: "setup_unavailable" } }, { status: 503 });
  try {
    const body = schema.parse(await request.json());
    if (!equalSecret(setupSecret, body.setupSecret)) return NextResponse.json({ error: { message: "Setup secret is incorrect.", code: "invalid_setup_secret" } }, { status: 403 });
    const changed = await withTransaction(async (connection) => {
      await connection.execute("SELECT pg_advisory_xact_lock(727272)");
      const [adminRows] = await connection.execute("SELECT COUNT(*)::text AS admins FROM app_users WHERE role='admin'");
      if (Number((adminRows as Array<{ admins?: string }>)[0]?.admins || 0) > 0) throw new Error("An administrator already exists. Bootstrap is closed.");
      await connection.execute("INSERT INTO app_settings (setting_key,setting_value) VALUES ('admin_bootstrap_claimed',?)", [user.userId]);
      const [result] = await connection.execute("UPDATE app_users SET role='admin' WHERE user_id=?", [user.userId]);
      return (result as unknown as { affectedRows: number }).affectedRows;
    });
    if (!changed) return NextResponse.json({ error: { message: "The signed-in user could not be promoted.", code: "bootstrap_closed" } }, { status: 409 });
    await audit("admin.bootstrap_completed", user.userId, "user", user.userId);
    return NextResponse.json({ ok: true });
  } catch (error) { return NextResponse.json({ error: { message: error instanceof Error ? error.message : "Invalid setup request." } }, { status: 400 }); }
}
