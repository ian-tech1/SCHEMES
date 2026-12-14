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
    const daily = await rows<{ day: string; requests: number; tokens: number }>("SELECT DATE(created_at) AS day,COUNT(*) AS requests,SUM(prompt_tokens+completion_tokens) AS tokens FROM usage_events WHERE api_key_id=? AND created_at>=UTC_DATE()-INTERVAL 29 DAY GROUP BY DATE(created_at) ORDER BY day", [key.id]);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/usage", success: true });
    return NextResponse.json({ key: { id: key.id, name: key.name }, totals: { requests: Number(totals?.requests || 0), promptTokens: Number(totals?.prompt_tokens || 0), completionTokens: Number(totals?.completion_tokens || 0), estimatedCostUsd: Number(totals?.cost || 0), failures: Number(totals?.failures || 0) }, daily: daily.map((row) => ({ ...row, requests: Number(row.requests), tokens: Number(row.tokens) })) }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/usage", success: false, errorCode: "service_unavailable" }); } catch { /* Preserve service response. */ }
    return jsonError("Usage data is temporarily unavailable.", 503, "service_unavailable");
  }
}
