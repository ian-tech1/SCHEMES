import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { rows } from "@/lib/db";
import { jsonError } from "@/lib/http";
import {
  analyticsBreakdowns, clampDays, hasSliceASchema, recentUsageEvents, usageEventsToCsv,
} from "@/lib/usage";

export const runtime = "nodejs";

/**
 * Usage for the calling key: totals, limits/remaining, daily series,
 * breakdowns (provider/endpoint/model), recent request history.
 * `?days=30` sets the breakdown/history window; `?format=csv` exports
 * this key's request history as CSV.
 */
export async function GET(request: NextRequest) {
  const key = await authenticateApiKey(request, "usage:read");
  if (key instanceof Response) return key;
  const days = clampDays(request.nextUrl.searchParams.get("days"), 30);
  try {
    if (request.nextUrl.searchParams.get("format") === "csv") {
      const events = await recentUsageEvents({ apiKeyId: key.id, days, limit: 5000 });
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/usage", success: true, applicationId: key.applicationId });
      return new Response(usageEventsToCsv(events), {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="iantech-ai-key-usage-${days}d.csv"`,
          "cache-control": "no-store",
          "x-request-id": key.requestId,
        },
      });
    }

    const extended = await hasSliceASchema();
    const [totals] = await rows<{ requests: number; prompt_tokens: number; completion_tokens: number; cost: string | number; failures: number; avg_duration_ms: string | number | null }>(
      `SELECT COUNT(*) AS requests,COALESCE(SUM(prompt_tokens),0) AS prompt_tokens,
              COALESCE(SUM(completion_tokens),0) AS completion_tokens,
              COALESCE(SUM(estimated_cost_usd),0) AS cost,
              SUM(CASE WHEN success=0 THEN 1 ELSE 0 END) AS failures,
              ${extended ? "AVG(duration_ms)" : "NULL"} AS avg_duration_ms
         FROM usage_events WHERE api_key_id=?`,
      [key.id],
    );
    const [limits] = await rows<{
      requests_per_day: number; tokens_per_month: number; quota_day: string | null;
      quota_daily_requests: number; quota_month: string | null; quota_month_tokens: number;
      requests_per_minute?: number | null;
    }>(
      `SELECT requests_per_day,tokens_per_month,quota_day,quota_daily_requests,quota_month,quota_month_tokens
              ${extended ? ",requests_per_minute" : ""}
         FROM api_keys WHERE id=?`,
      [key.id],
    );
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    const usedToday = limits && String(limits.quota_day || "").slice(0, 10) === today ? Number(limits.quota_daily_requests) : 0;
    const usedMonth = limits && limits.quota_month === month ? Number(limits.quota_month_tokens) : 0;
    const daily = await rows<{ day: string; requests: number; tokens: number; failures: number }>(
      `SELECT DATE(created_at) AS day,COUNT(*) AS requests,SUM(prompt_tokens+completion_tokens) AS tokens,
              SUM(CASE WHEN success=0 THEN 1 ELSE 0 END) AS failures
         FROM usage_events WHERE api_key_id=? AND created_at>=CURRENT_DATE-INTERVAL '${days - 1} days'
        GROUP BY DATE(created_at) ORDER BY day`,
      [key.id],
    );
    const [analytics, history] = await Promise.all([
      analyticsBreakdowns(days, key.id),
      recentUsageEvents({ apiKeyId: key.id, days, limit: 50 }),
    ]);

    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/usage", success: true, applicationId: key.applicationId });
    const requests = Number(totals?.requests || 0);
    const failures = Number(totals?.failures || 0);
    return NextResponse.json(
      {
        key: { id: key.id, name: key.name, applicationId: key.applicationId, plan: key.planSlug },
        totals: {
          requests,
          promptTokens: Number(totals?.prompt_tokens || 0),
          completionTokens: Number(totals?.completion_tokens || 0),
          estimatedCostUsd: Number(totals?.cost || 0),
          failures,
          errorRate: requests ? Number((failures / requests).toFixed(4)) : 0,
          avgDurationMs: totals?.avg_duration_ms == null ? null : Math.round(Number(totals.avg_duration_ms)),
        },
        daily: daily.map((row) => ({
          day: typeof row.day === "string" ? row.day.slice(0, 10) : new Date(row.day).toISOString().slice(0, 10),
          requests: Number(row.requests),
          tokens: Number(row.tokens),
          failures: Number(row.failures || 0),
        })),
        limits: {
          requestsPerDay: Number(limits?.requests_per_day || 0),
          tokensPerMonth: Number(limits?.tokens_per_month || 0),
          requestsPerMinute: limits?.requests_per_minute == null ? null : Number(limits.requests_per_minute),
          requestsUsedToday: usedToday,
          requestsRemainingToday: Math.max(0, Number(limits?.requests_per_day || 0) - usedToday),
          tokensUsedThisMonth: usedMonth,
          tokensRemainingThisMonth: Math.max(0, Number(limits?.tokens_per_month || 0) - usedMonth),
          dailyResetAt: `${today}T24:00:00.000Z`,
        },
        analytics,
        history,
      },
      { headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
    );
  } catch {
    try {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/usage", success: false, errorCode: "service_unavailable", applicationId: key.applicationId });
    } catch { /* Preserve service response. */ }
    return jsonError("Usage data is temporarily unavailable.", 503, "service_unavailable");
  }
}
