import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { rows } from "@/lib/db";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

/**
 * Audit-log viewer API (audit_logs was write-only before slice D).
 * Filters: q (action/target/actor search), action, actorId, targetType,
 * sinceDays. Returns a page plus 30-day action counts for the summary.
 */
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const params = request.nextUrl.searchParams;
    const query = params.get("q")?.trim().slice(0, 120) || "";
    const action = params.get("action")?.trim().slice(0, 96) || "";
    const actorId = params.get("actorId")?.trim().slice(0, 191) || "";
    const targetType = params.get("targetType")?.trim().slice(0, 64) || "";
    const sinceDays = Math.min(365, Math.max(1, Number(params.get("sinceDays") || 90)));
    const limit = Math.min(200, Math.max(1, Number(params.get("limit") || 100)));
    const offset = Math.max(0, Number(params.get("offset") || 0));

    const filters: string[] = ["a.created_at > CURRENT_TIMESTAMP - (? * INTERVAL '1 day')"];
    const values: unknown[] = [sinceDays];
    if (query) {
      filters.push("(a.action ILIKE ? OR a.target_id ILIKE ? OR a.actor_id ILIKE ? OR u.email ILIKE ?)");
      values.push(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`);
    }
    if (action) { filters.push("a.action=?"); values.push(action); }
    if (actorId) { filters.push("a.actor_id=?"); values.push(actorId); }
    if (targetType) { filters.push("a.target_type=?"); values.push(targetType); }
    const where = filters.join(" AND ");

    const data = await rows(
      `SELECT a.id,a.actor_id,a.action,a.target_type,a.target_id,a.metadata,a.created_at,
              u.email AS actor_email,u.display_name AS actor_name
         FROM audit_logs a
         LEFT JOIN app_users u ON u.user_id=a.actor_id
        WHERE ${where}
        ORDER BY a.created_at DESC,a.id DESC
        LIMIT ? OFFSET ?`,
      [...values, limit, offset],
    );
    const [total] = await rows<{ total: number }>(
      `SELECT COUNT(*) AS total FROM audit_logs a LEFT JOIN app_users u ON u.user_id=a.actor_id WHERE ${where}`,
      values,
    );
    const byAction = await rows<{ action: string; events: number }>(
      `SELECT action,COUNT(*) AS events FROM audit_logs
        WHERE created_at > CURRENT_TIMESTAMP - INTERVAL '30 days'
        GROUP BY action ORDER BY events DESC LIMIT 20`,
    );
    return NextResponse.json(
      { data, total: Number(total?.total || 0), limit, offset, byAction },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return jsonError("Audit log unavailable.", 503, "service_unavailable");
  }
}
