import { randomUUID } from "node:crypto";
import { rows, execute } from "@/lib/db";
import { apiKeyEqual, hashPlatformKey } from "@/lib/crypto";

export type ApiKeyContext = { id: string; name: string; createdBy: string; permissions: string[]; requestId: string };
type KeyRow = { id: string; key_hash: string; name: string; permissions: string | string[]; created_by: string; revoked_at: Date | null; expires_at: Date | null; requests_per_day: number; tokens_per_month: number };

export async function authenticateApiKey(request: Request, permission: string): Promise<ApiKeyContext | Response> {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token.startsWith("ITAI_") || token.length < 40) return new Response(JSON.stringify({ error: { message: "A valid IAN TECH AI bearer key is required.", code: "invalid_api_key" } }), { status: 401, headers: { "content-type": "application/json", "www-authenticate": "Bearer" } });
  const prefix = token.slice(0, 14);
  const matches = await rows<KeyRow>("SELECT id,key_hash,name,permissions,created_by,revoked_at,expires_at,requests_per_day,tokens_per_month FROM api_keys WHERE key_prefix=? LIMIT 1", [prefix]);
  const row = matches[0];
  const calculated = hashPlatformKey(token);
  if (!row || !apiKeyEqual(row.key_hash, calculated) || row.revoked_at || (row.expires_at && new Date(row.expires_at).getTime() <= Date.now())) {
    return new Response(JSON.stringify({ error: { message: "The API key is invalid, expired or revoked.", code: "invalid_api_key" } }), { status: 401, headers: { "content-type": "application/json", "www-authenticate": "Bearer" } });
  }
  let permissions: string[] = [];
  try { permissions = Array.isArray(row.permissions) ? row.permissions : JSON.parse(row.permissions); } catch { permissions = []; }
  if (!permissions.includes(permission) && !permissions.includes("*")) return new Response(JSON.stringify({ error: { message: "This key is not permitted to call this endpoint.", code: "permission_denied" } }), { status: 403, headers: { "content-type": "application/json" } });

  const quotas = await rows<{ requests: number; tokens: number }>(
    "SELECT SUM(CASE WHEN created_at >= UTC_DATE() THEN 1 ELSE 0 END) AS requests, SUM(CASE WHEN created_at >= DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01') THEN prompt_tokens+completion_tokens ELSE 0 END) AS tokens FROM usage_events WHERE api_key_id=?",
    [row.id],
  );
  const current = quotas[0] || { requests: 0, tokens: 0 };
  if (Number(current.requests || 0) >= row.requests_per_day) return new Response(JSON.stringify({ error: { message: "Daily request quota exceeded.", code: "rate_limit_exceeded" } }), { status: 429, headers: { "content-type": "application/json", "retry-after": "3600" } });
  if (Number(current.tokens || 0) >= row.tokens_per_month) return new Response(JSON.stringify({ error: { message: "Monthly token quota exceeded.", code: "quota_exceeded" } }), { status: 429, headers: { "content-type": "application/json" } });
  await execute("UPDATE api_keys SET last_used_at=UTC_TIMESTAMP() WHERE id=?", [row.id]);
  return { id: row.id, name: row.name, createdBy: row.created_by, permissions, requestId: randomUUID() };
}

export async function recordUsage(input: {
  requestId: string; keyId?: string | null; userId?: string | null; provider?: string; model?: string; endpoint: string;
  promptTokens?: number; completionTokens?: number; estimatedCostUsd?: number; success: boolean; errorCode?: string;
}) {
  await execute(
    "INSERT INTO usage_events (request_id,api_key_id,user_id,provider,model,endpoint,prompt_tokens,completion_tokens,estimated_cost_usd,success,error_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    [input.requestId, input.keyId || null, input.userId || null, input.provider || "", input.model || "", input.endpoint.slice(0, 100), input.promptTokens || 0, input.completionTokens || 0, input.estimatedCostUsd || 0, input.success ? 1 : 0, (input.errorCode || "").slice(0, 64)],
  );
}
