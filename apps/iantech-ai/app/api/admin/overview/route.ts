import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, isResponse } from "@/lib/auth";
import {
  analyticsBreakdowns, clampDays, dashboardStats, recentUsageEvents, usageEventsToCsv,
} from "@/lib/usage";
import { providerHealth } from "@/lib/provider";
import { rows } from "@/lib/db";

export const runtime = "nodejs";

/**
 * Dashboard analytics.
 *   GET /api/admin/overview?days=30            totals, daily series, breakdowns
 *   GET /api/admin/overview?days=30&format=csv usage_events CSV export
 */
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const days = clampDays(request.nextUrl.searchParams.get("days"), 14);
  try {
    if (request.nextUrl.searchParams.get("format") === "csv") {
      const events = await recentUsageEvents({ days, limit: 5000 });
      return new Response(usageEventsToCsv(events), {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="iantech-ai-usage-${days}d.csv"`,
          "cache-control": "no-store",
        },
      });
    }
    const [stats, health, knowledge, analytics] = await Promise.all([
      dashboardStats(days),
      providerHealth(),
      rows<{ collections: number; documents: number }>(
        "SELECT (SELECT COUNT(*) FROM knowledge_collections) AS collections,(SELECT COUNT(*) FROM knowledge_documents WHERE status='ready') AS documents",
      ),
      analyticsBreakdowns(days),
    ]);
    return NextResponse.json(
      {
        ...stats,
        days,
        analytics,
        providerHealth: health,
        knowledge: {
          collections: Number(knowledge[0]?.collections || 0),
          documents: Number(knowledge[0]?.documents || 0),
        },
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: { message: "Dashboard data is temporarily unavailable.", code: "dashboard_unavailable" } },
      { status: 503 },
    );
  }
}
