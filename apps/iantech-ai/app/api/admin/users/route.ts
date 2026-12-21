import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasUsersV2, isResponse, requireAdmin } from "@/lib/auth";
import { rows } from "@/lib/db";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { createLocalUserByAdmin, publicOrigin, sendVerificationEmail } from "@/lib/local-auth";

export const runtime = "nodejs";

/**
 * Admin user management. Non-admins never reach this route (requireAdmin);
 * their self-service is scoped to their own account/keys/documents/
 * collections by owner checks in those routes (see lib/auth.ts requireUser).
 */
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const v2 = await hasUsersV2();
    const query = request.nextUrl.searchParams.get("q")?.trim().slice(0, 120) || "";
    const role = request.nextUrl.searchParams.get("role");
    const status = request.nextUrl.searchParams.get("status");
    const limit = Math.min(200, Math.max(1, Number(request.nextUrl.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(request.nextUrl.searchParams.get("offset") || 0));
    const filters: string[] = ["1=1"];
    const params: unknown[] = [];
    if (query) { filters.push("(u.email ILIKE ? OR u.display_name ILIKE ? OR u.user_id ILIKE ?)"); params.push(`%${query}%`, `%${query}%`, `%${query}%`); }
    if (role === "admin" || role === "user") { filters.push("u.role=?"); params.push(role); }
    if (v2 && (status === "active" || status === "suspended")) { filters.push("u.status=?"); params.push(status); }
    const where = filters.join(" AND ");
    const data = await rows(
      `SELECT u.user_id,u.email,u.display_name,u.role,u.created_at,u.updated_at,
              ${v2 ? "u.status,u.email_verified_at,u.suspended_at,u.suspended_reason,u.last_login_at" : "'active' AS status,NULL AS email_verified_at,NULL AS suspended_at,'' AS suspended_reason,NULL AS last_login_at"},
              (c.user_id IS NOT NULL) AS has_local_password,
              (SELECT COUNT(*) FROM api_keys k WHERE k.created_by=u.user_id AND k.revoked_at IS NULL) AS active_keys,
              (SELECT COUNT(*) FROM generated_documents g WHERE g.created_by=u.user_id) AS documents,
              (SELECT COUNT(*) FROM knowledge_collections kc WHERE kc.created_by=u.user_id) AS collections
         FROM app_users u
         LEFT JOIN local_credentials c ON c.user_id=u.user_id
        WHERE ${where}
        ORDER BY u.created_at DESC
        LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    const [counts] = await rows<{ total: number; admins: number; suspended: number; unverified: number }>(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE role='admin') AS admins,
              ${v2 ? "COUNT(*) FILTER (WHERE status='suspended')" : "0"} AS suspended,
              ${v2 ? "COUNT(*) FILTER (WHERE email_verified_at IS NULL AND email<>'')" : "0"} AS unverified
         FROM app_users`,
    );
    return NextResponse.json(
      { data, counts, limit, offset },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return jsonError("Users unavailable. Has migration 0006 been applied?", 503, "service_unavailable");
  }
}

const createSchema = z.object({
  email: z.string().email().max(254),
  displayName: z.string().min(2).max(160),
  password: z.string().min(12).max(256),
  role: z.enum(["user", "admin"]).default("user"),
  sendVerification: z.boolean().default(false),
}).strict();

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const body = createSchema.parse(await request.json());
    const account = await createLocalUserByAdmin(body);
    let emailDelivery: string | undefined;
    if (body.sendVerification) {
      const origin = publicOrigin(request.nextUrl.origin);
      emailDelivery = (await sendVerificationEmail(account, origin).catch(() => ({ delivery: "failed" as const }))).delivery;
    }
    await audit("admin.user_created", user.userId, "user", account.userId, { role: account.role, emailDelivery });
    return NextResponse.json({ ok: true, user: account, emailDelivery }, { status: 201 });
  } catch (error) {
    const code = (error as { code?: string }).code;
    return jsonError(
      error instanceof Error ? error.message : "User creation failed.",
      code === "email_exists" ? 409 : 400,
      code || "invalid_request",
    );
  }
}
