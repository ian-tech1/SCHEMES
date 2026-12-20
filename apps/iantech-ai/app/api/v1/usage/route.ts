import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { rows } from "@/lib/db";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  const key = await authenticateApiKey(request, "usage:read");
  if (key instanceof Response) return key;
  try {
    const [totals] = await rows<{ requests: number; prompt_tokens: number; completion_tokens: number; cost: string | number; failures: number }>("SELECT COUNT(*) AS requests,COALESCE(SUM(prompt_tokens),0) AS prompt_tokens,COALESCE(SUM(completion_tokens),0) AS completion_tokens,COALESCE(SUM(estimated_cost_usd),0) AS cost,SUM(CASE WHEN success=0 THEN 1 ELSE 0 END) AS failures FROM usage_events WHERE api_key_id=?", [key.id]);
    const [limits] = await rows<{ requests_per_day: number; tokens_per_month: number; quota_day: string | null; quota_daily_requests: number; quota_month: string | null; quota_month_tokens: number }>("SELECT requests_per_day,tokens_per_month,quota_day,quota_daily_requests,quota_month,quota_month_tokens FROM api_keys WHERE id=?", [key.id]);
    const today = new Date().toISOString().slice(0, 10); const month = today.slice(0, 7);
    const usedToday = limits && String(limits.quota_day || "").slice(0, 10) === today ? Number(limits.quota_daily_requests) : 0;
    const usedMonth = limits && limits.quota_month === month ? Number(limits.quota_month_tokens) : 0;
    const daily = await rows<{ day: string; requests: number; tokens: number }>("SELECT DATE(created_at) AS day,COUNT(*) AS requests,SUM(prompt_tokens+completion_tokens) AS tokens FROM usage_events WHERE api_key_id=? AND created_at>=UTC_DATE()-INTERVAL 29 DAY GROUP BY DATE(created_at) ORDER BY day", [key.id]);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/usage", success: true });
    return NextResponse.json({ key: { id: key.id, name: key.name }, totals: { requests: Number(totals?.requests || 0), promptTokens: Number(totals?.prompt_tokens || 0), completionTokens: Number(totals?.completion_tokens || 0), estimatedCostUsd: Number(totals?.cost || 0), failures: Number(totals?.failures || 0) }, daily: daily.map((row) => ({ ...row, requests: Number(row.requests), tokens: Number(row.tokens) })), limits: { requestsPerDay: Number(limits?.requests_per_day || 0), tokensPerMonth: Number(limits?.tokens_per_month || 0), requestsUsedToday: usedToday, requestsRemainingToday: Math.max(0, Number(limits?.requests_per_day || 0) - usedToday), tokensUsedThisMonth: usedMonth, tokensRemainingThisMonth: Math.max(0, Number(limits?.tokens_per_month || 0) - usedMonth), dailyResetAt: `${today}T24:00:00.000Z` } }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/usage", success: false, errorCode: "service_unavailable" }); } catch { /* Preserve service response. */ }
    return jsonError("Usage data is temporarily unavailable.", 503, "service_unavailable");
  }
}
