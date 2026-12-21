import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasUsersV2, isResponse, requireAdmin, revokeUserSessions } from "@/lib/auth";
import { execute, rows } from "@/lib/db";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { publicOrigin, sendPasswordResetEmail, sendVerificationEmail } from "@/lib/local-auth";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

type TargetUser = {
  user_id: string; email: string; display_name: string; role: string;
  status?: string; has_local_password: boolean;
};

async function loadTarget(id: string): Promise<TargetUser | null> {
  const v2 = await hasUsersV2();
  const [target] = await rows<TargetUser>(
    `SELECT u.user_id,u.email,u.display_name,u.role,${v2 ? "u.status," : "'active' AS status,"}
            (c.user_id IS NOT NULL) AS has_local_password
       FROM app_users u LEFT JOIN local_credentials c ON c.user_id=u.user_id
      WHERE u.user_id=? LIMIT 1`,
    [decodeURIComponent(id)],
  );
  return target || null;
}

async function activeAdminCount(): Promise<number> {
  const v2 = await hasUsersV2();
  const [row] = await rows<{ admins: number }>(
    `SELECT COUNT(*) AS admins FROM app_users WHERE role='admin'${v2 ? " AND status='active'" : ""}`,
  );
  return Number(row?.admins || 0);
}

const patchSchema = z.object({
  role: z.enum(["user", "admin"]).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  suspendedReason: z.string().max(500).optional(),
  displayName: z.string().trim().min(2).max(160).optional(),
  emailVerified: z.boolean().optional(),
}).strict();

/**
 * Role / suspend / reactivate / verify. Guards: an admin cannot demote or
 * suspend themselves, and the last active admin cannot be demoted or
 * suspended. Suspension revokes the user's sessions immediately.
 * There is deliberately no DELETE: suspend instead, so keys, documents and
 * audit history keep their owner.
 */
export async function PATCH(request: NextRequest, { params }: Context) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const { id } = await params;
  const target = await loadTarget(id).catch(() => null);
  if (!target) return jsonError("User not found.", 404, "not_found");
  try {
    const body = patchSchema.parse(await request.json());
    const v2 = await hasUsersV2();
    const demoting = body.role === "user" && target.role === "admin";
    const suspending = body.status === "suspended" && target.status !== "suspended";
    if ((demoting || suspending) && target.user_id === user.userId) {
      return jsonError("You cannot demote or suspend your own account.", 400, "self_action_blocked");
    }
    if ((demoting || suspending) && target.role === "admin" && (await activeAdminCount()) <= 1) {
      return jsonError("This is the last active administrator; promote another admin first.", 400, "last_admin");
    }
    const sets: string[] = [];
    const values: unknown[] = [];
    if (body.role !== undefined) { sets.push("role=?"); values.push(body.role); }
    if (body.displayName !== undefined) { sets.push("display_name=?"); values.push(body.displayName); }
    if (v2 && body.status !== undefined) {
      sets.push("status=?"); values.push(body.status);
      if (body.status === "suspended") {
        sets.push("suspended_at=CURRENT_TIMESTAMP", "suspended_reason=?");
        values.push(body.suspendedReason || "");
      } else {
        sets.push("suspended_at=NULL", "suspended_reason=''");
      }
    }
    if (v2 && body.emailVerified !== undefined) {
      sets.push(body.emailVerified ? "email_verified_at=CURRENT_TIMESTAMP" : "email_verified_at=NULL");
    }
    if (sets.length) {
      await execute(`UPDATE app_users SET ${sets.join(",")},updated_at=CURRENT_TIMESTAMP WHERE user_id=?`, [...values, target.user_id]);
    }
    if (suspending || demoting) await revokeUserSessions(target.user_id);
    await audit("admin.user_updated", user.userId, "user", target.user_id, { ...body, suspendedReason: undefined });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "User update failed.", 400, "invalid_request");
  }
}

const actionSchema = z.object({
  action: z.enum(["issue-password-reset", "issue-email-verification", "revoke-sessions"]),
}).strict();

/**
 * One-time link issuing for admins (the manual path when SMTP is not
 * configured) and session revocation. The link is returned once to the
 * requesting admin and never written to the audit log.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const { id } = await params;
  const target = await loadTarget(id).catch(() => null);
  if (!target) return jsonError("User not found.", 404, "not_found");
  try {
    const body = actionSchema.parse(await request.json());
    const origin = publicOrigin(request.nextUrl.origin);
    if (body.action === "revoke-sessions") {
      await revokeUserSessions(target.user_id);
      await audit("admin.user_sessions_revoked", user.userId, "user", target.user_id);
      return NextResponse.json({ ok: true, message: "All sessions for this user have been revoked." });
    }
    if (!target.email) return jsonError("This user has no email address.", 400, "no_email");
    if (body.action === "issue-password-reset" && !target.has_local_password) {
      return jsonError("This user signs in with OAuth and has no local password to reset.", 400, "no_local_password");
    }
    const account = { userId: target.user_id, email: target.email, displayName: target.display_name };
    const { delivery, token } = body.action === "issue-password-reset"
      ? await sendPasswordResetEmail(account, origin)
      : await sendVerificationEmail(account, origin);
    const link = body.action === "issue-password-reset"
      ? `${origin}/login?resetToken=${encodeURIComponent(token)}`
      : `${origin}/login?verifyToken=${encodeURIComponent(token)}`;
    await audit(
      body.action === "issue-password-reset" ? "admin.password_reset_issued" : "admin.email_verification_issued",
      user.userId, "user", target.user_id, { emailDelivery: delivery },
    );
    return NextResponse.json({
      ok: true,
      emailDelivery: delivery,
      // Returned once so the admin can hand it over when email is unavailable.
      link,
      expiresIn: body.action === "issue-password-reset" ? "1 hour" : "24 hours",
      message: delivery === "sent"
        ? "Email sent. The one-time link is also shown here once."
        : "Email delivery is not configured or failed; share this one-time link with the user directly.",
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Action failed.", 400, "invalid_request");
  }
}
