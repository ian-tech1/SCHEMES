import { randomUUID } from "node:crypto";
import { rows, withTransaction } from "@/lib/db";
import { apiKeyEqual, hashPlatformKey } from "@/lib/crypto";
import {
  clientIpFromRequest, isIpAllowed, isModelAllowed, isProviderAllowed,
  parseStringList, rateLimitDecision,
} from "@/lib/key-service";
import { hasSliceASchema } from "@/lib/usage";
import { effectiveLimits } from "@/lib/billing/plans";
import { activeSubscription } from "@/lib/billing/service";

export type ApiKeyContext = {
  id: string;
  name: string;
  createdBy: string;
  permissions: string[];
  requestId: string;
  applicationId: string | null;
  allowedModels: string[];
  allowedProviders: string[];
  planSlug: string | null;
  startedAt: number;
};

type KeyRow = {
  id: string; key_hash: string; name: string; permissions: string | string[];
  created_by: string; revoked_at: Date | null; expires_at: Date | string | null;
  requests_per_day: number; tokens_per_month: number;
  application_id?: string | null; is_active?: number; requests_per_minute?: number | null;
  ip_allowlist?: string | string[]; allowed_models?: string | string[]; allowed_providers?: string | string[];
};

export type AuthenticateOptions = {
  /** Requested model, when the caller knows it (chat/embeddings/images). */
  model?: string | null;
  /** Requested provider, when the caller knows it. */
  provider?: string | null;
};

export function estimateTokenReservation(input: unknown, maxCompletionTokens = 0): number {
  const promptBytes = Buffer.byteLength(JSON.stringify(input ?? ""), "utf8");
  return Math.max(0, Math.ceil(promptBytes) + Math.max(0, Math.floor(maxCompletionTokens)));
}

function errorResponse(message: string, code: string, status: number, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ error: { message, code, type: status >= 500 ? "server_error" : status === 429 ? "rate_limit_error" : status === 401 ? "authentication_error" : "invalid_request_error" } }), { status, headers: { "content-type": "application/json", ...headers } });
}

function readApiKey(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  if (/^Bearer\s+/i.test(authorization)) return authorization.replace(/^Bearer\s+/i, "").trim();
  return request.headers.get("x-api-key")?.trim() || "";
}

/**
 * Start times for in-flight requests, so recordUsage can store a real
 * duration_ms without every route having to thread a timestamp through.
 * Entries are consumed by recordUsage and pruned after 30 minutes.
 */
const requestStarts = new Map<string, number>();
function rememberStart(requestId: string) {
  const now = Date.now();
  if (requestStarts.size > 5000) {
    for (const [id, started] of requestStarts) {
      if (now - started > 30 * 60_000) requestStarts.delete(id);
    }
  }
  requestStarts.set(requestId, now);
  return now;
}
function consumeStart(requestId: string): number | null {
  const started = requestStarts.get(requestId);
  requestStarts.delete(requestId);
  return started ?? null;
}

export async function authenticateApiKey(
  request: Request,
  permission: string,
  reservedTokens = 0,
  options: AuthenticateOptions = {},
): Promise<ApiKeyContext | Response> {
  const token = readApiKey(request);
  if (!token.startsWith("ITAI_") || token.length < 40) return errorResponse("A valid IAN TECH AI API key is required in Authorization: Bearer or x-api-key.", "invalid_api_key", 401, { "www-authenticate": "Bearer" });
  if (!Number.isSafeInteger(reservedTokens) || reservedTokens < 0 || reservedTokens > 1_000_000_000) return errorResponse("Invalid token reservation.", "invalid_request", 400);
  const prefix = token.slice(0, 14);
  const extended = await hasSliceASchema();
  const columns = extended
    ? "id,key_hash,name,permissions,created_by,revoked_at,expires_at,requests_per_day,tokens_per_month,application_id,is_active,requests_per_minute,ip_allowlist,allowed_models,allowed_providers"
    : "id,key_hash,name,permissions,created_by,revoked_at,expires_at,requests_per_day,tokens_per_month";
  const row = (await rows<KeyRow>(`SELECT ${columns} FROM api_keys WHERE key_prefix=? LIMIT 1`, [prefix]))[0];
  if (!row || !apiKeyEqual(row.key_hash, hashPlatformKey(token)) || row.revoked_at || (row.expires_at && new Date(row.expires_at).getTime() <= Date.now())) {
    return errorResponse("The API key is invalid, expired or revoked.", "invalid_api_key", 401, { "www-authenticate": "Bearer" });
  }
  if (extended && Number(row.is_active ?? 1) === 0) {
    return errorResponse("This API key is deactivated.", "key_deactivated", 401, { "www-authenticate": "Bearer" });
  }
  const permissions = parseStringList(row.permissions);
  if (!permissions.includes(permission) && !permissions.includes("*")) return errorResponse("This key is not permitted to call this endpoint.", "permission_denied", 403);

  // Key policy: IP allowlist, model and provider restrictions.
  const ipAllowlist = extended ? parseStringList(row.ip_allowlist) : [];
  if (!isIpAllowed(clientIpFromRequest(request), ipAllowlist)) {
    return errorResponse("This API key is not allowed from your IP address.", "ip_not_allowed", 403);
  }
  const allowedModels = extended ? parseStringList(row.allowed_models) : [];
  if (!isModelAllowed(options.model, allowedModels)) {
    return errorResponse(`This API key is not permitted to use model "${options.model}".`, "model_not_allowed", 403);
  }
  const allowedProviders = extended ? parseStringList(row.allowed_providers) : [];
  if (!isProviderAllowed(options.provider, allowedProviders)) {
    return errorResponse(`This API key is not permitted to use provider "${options.provider}".`, "provider_not_allowed", 403);
  }

  // Plan quota hook: an active subscription's plan limits tighten (never
  // loosen) the per-key quotas. No subscription = key quotas only, exactly
  // as before billing existed.
  const applicationId = extended ? row.application_id || null : null;
  let planLimits = null;
  let planSlug: string | null = null;
  if (extended) {
    try {
      const sub = await activeSubscription(row.created_by, applicationId);
      if (sub) {
        planSlug = sub.plan.slug;
        planLimits = {
          requestsPerDay: sub.plan.requestsPerDay,
          tokensPerMonth: sub.plan.tokensPerMonth,
          requestsPerMinute: sub.plan.requestsPerMinute,
        };
      }
    } catch {
      // Billing tables unavailable: fall back to key quotas rather than
      // failing every API call.
      planLimits = null;
    }
  }
  const limits = effectiveLimits(
    {
      requestsPerDay: Number(row.requests_per_day),
      tokensPerMonth: Number(row.tokens_per_month),
      requestsPerMinute: extended && row.requests_per_minute != null ? Number(row.requests_per_minute) : null,
    },
    planLimits,
  );

  const requestId = randomUUID();
  const decision = await withTransaction(async (connection) => {
    // Serialize quota decisions per key so the per-minute window and the
    // daily/monthly counters cannot race each other.
    await connection.execute("SELECT id FROM api_keys WHERE id=? FOR UPDATE", [row.id]);

    if (limits.requestsPerMinute != null) {
      const [recent] = await connection.execute(
        `SELECT
           (SELECT COUNT(*) FROM usage_events WHERE api_key_id=? AND created_at > CURRENT_TIMESTAMP - INTERVAL '60 seconds')
           + (SELECT COUNT(*) FROM api_key_quota_reservations WHERE api_key_id=? AND created_at > CURRENT_TIMESTAMP - INTERVAL '60 seconds')
           AS recent_requests`,
        [row.id, row.id],
      );
      const recentRequests = Number((recent as { recent_requests: number }[])[0]?.recent_requests || 0);
      if (!rateLimitDecision({ requestsInLastMinute: recentRequests, requestsPerMinute: limits.requestsPerMinute }).allowed) {
        return { error: "minute_rate_limit" as const };
      }
    }

    const [expiredRows] = await connection.execute("SELECT request_id,CASE WHEN created_at>=DATE_TRUNC('month', CURRENT_TIMESTAMP) THEN reserved_tokens ELSE 0 END AS reserved_tokens FROM api_key_quota_reservations WHERE api_key_id=? AND created_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes' FOR UPDATE", [row.id]);
    const expired = expiredRows as { request_id: string; reserved_tokens: number }[];
    if (expired.length) {
      const abandonedTokens = expired.reduce((sum, item) => sum + Number(item.reserved_tokens || 0), 0);
      await connection.execute("UPDATE api_keys SET quota_month_tokens=CASE WHEN quota_month=TO_CHAR(CURRENT_TIMESTAMP,'YYYY-MM') THEN GREATEST(quota_month_tokens-?,0) ELSE quota_month_tokens END WHERE id=?", [abandonedTokens, row.id]);
      await connection.execute("DELETE FROM api_key_quota_reservations WHERE api_key_id=? AND created_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes'", [row.id]);
    }
    const [result] = await connection.execute(
      `UPDATE api_keys SET quota_daily_requests=CASE WHEN quota_day=CURRENT_DATE THEN quota_daily_requests+1 ELSE 1 END,quota_day=CURRENT_DATE,quota_month_tokens=CASE WHEN quota_month=TO_CHAR(CURRENT_TIMESTAMP,'YYYY-MM') THEN quota_month_tokens+? ELSE ? END,quota_month=TO_CHAR(CURRENT_TIMESTAMP,'YYYY-MM'),last_used_at=CURRENT_TIMESTAMP
        WHERE id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)
          ${extended ? "AND is_active=1" : ""}
          AND (quota_day IS NULL OR quota_day<>CURRENT_DATE OR quota_daily_requests<?)
          AND (quota_month IS NULL OR quota_month<>TO_CHAR(CURRENT_TIMESTAMP,'YYYY-MM') OR quota_month_tokens+?<=?)`,
      [reservedTokens, reservedTokens, row.id, limits.requestsPerDay, reservedTokens, limits.tokensPerMonth],
    );
    if ((result as { affectedRows: number }).affectedRows) {
      await connection.execute("INSERT INTO api_key_quota_reservations (request_id,api_key_id,reserved_tokens) VALUES (?,?,?)", [requestId, row.id, reservedTokens]);
      return { error: null as null };
    }
    const [states] = await connection.execute("SELECT revoked_at,expires_at,quota_day,quota_daily_requests FROM api_keys WHERE id=?", [row.id]);
    const state = (states as { revoked_at: Date | null; expires_at: Date | string | null; quota_day: Date | string | null; quota_daily_requests: number }[])[0];
    if (!state || state.revoked_at || (state.expires_at && new Date(state.expires_at).getTime() <= Date.now())) return { error: "invalid" as const };
    if (state.quota_day && new Date(state.quota_day).toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10) && Number(state.quota_daily_requests) >= limits.requestsPerDay) return { error: "rate_limit" as const };
    return { error: "token_limit" as const };
  });
  if (decision.error === "invalid") return errorResponse("The API key is invalid, expired or revoked.", "invalid_api_key", 401, { "www-authenticate": "Bearer" });
  if (decision.error === "minute_rate_limit") return errorResponse("Per-minute rate limit exceeded for this API key.", "rate_limit_exceeded", 429, { "retry-after": "60" });
  if (decision.error === "rate_limit") return errorResponse(planSlug ? "Daily request quota exceeded for this key's plan." : "Daily request quota exceeded.", "rate_limit_exceeded", 429, { "retry-after": "3600" });
  if (decision.error === "token_limit") return errorResponse(planSlug ? "Monthly token quota for this key's plan would be exceeded by this request." : "Monthly token quota would be exceeded by this request.", "quota_exceeded", 429);

  const startedAt = rememberStart(requestId);
  return {
    id: row.id, name: row.name, createdBy: row.created_by, permissions, requestId,
    applicationId, allowedModels, allowedProviders, planSlug, startedAt,
  };
}

/**
 * Post-auth model/provider check for routes that only learn the model after
 * authentication (e.g. a profile default). Returns a 403 Response or null.
 */
export function assertModelAllowed(key: ApiKeyContext, model?: string | null, provider?: string | null): Response | null {
  if (!isModelAllowed(model, key.allowedModels)) {
    return errorResponse(`This API key is not permitted to use model "${model}".`, "model_not_allowed", 403);
  }
  if (!isProviderAllowed(provider, key.allowedProviders)) {
    return errorResponse(`This API key is not permitted to use provider "${provider}".`, "provider_not_allowed", 403);
  }
  return null;
}

export async function recordUsage(input: {
  requestId: string; keyId?: string | null; userId?: string | null; provider?: string; model?: string; endpoint: string;
  promptTokens?: number; completionTokens?: number; estimatedCostUsd?: number; success: boolean; errorCode?: string;
  /** Explicit latency; otherwise measured from authenticateApiKey. */
  durationMs?: number | null;
  applicationId?: string | null;
}) {
  const startedAt = consumeStart(input.requestId);
  const durationMs = input.durationMs != null
    ? Math.max(0, Math.round(input.durationMs))
    : startedAt != null ? Math.max(0, Date.now() - startedAt) : null;
  const extended = await hasSliceASchema();
  await withTransaction(async (connection) => {
    const [reservations] = await connection.execute("SELECT api_key_id,reserved_tokens FROM api_key_quota_reservations WHERE request_id=? FOR UPDATE", [input.requestId]);
    const reservation = (reservations as { api_key_id: string; reserved_tokens: number }[])[0];
    const promptTokens = Math.max(0, Math.floor(input.promptTokens || 0));
    const completionTokens = Math.max(0, Math.floor(input.completionTokens || 0));

    // Attribute the event to the key's application when the caller did not.
    let applicationId = input.applicationId || null;
    if (extended && !applicationId && input.keyId) {
      const [keyRows] = await connection.execute("SELECT application_id FROM api_keys WHERE id=?", [input.keyId]);
      applicationId = (keyRows as { application_id: string | null }[])[0]?.application_id || null;
    }

    if (extended) {
      await connection.execute(
        "INSERT INTO usage_events (request_id,api_key_id,user_id,provider,model,endpoint,prompt_tokens,completion_tokens,estimated_cost_usd,success,error_code,duration_ms,application_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [input.requestId, input.keyId || null, input.userId || null, input.provider || "", input.model || "",
         input.endpoint.slice(0, 100), promptTokens, completionTokens, input.estimatedCostUsd || 0,
         input.success ? 1 : 0, (input.errorCode || "").slice(0, 64), durationMs, applicationId],
      );
    } else {
      await connection.execute(
        "INSERT INTO usage_events (request_id,api_key_id,user_id,provider,model,endpoint,prompt_tokens,completion_tokens,estimated_cost_usd,success,error_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [input.requestId, input.keyId || null, input.userId || null, input.provider || "", input.model || "",
         input.endpoint.slice(0, 100), promptTokens, completionTokens, input.estimatedCostUsd || 0,
         input.success ? 1 : 0, (input.errorCode || "").slice(0, 64)],
      );
    }
    if (!reservation && input.keyId && (promptTokens + completionTokens) > 0) {
      // Reservation expired and was refunded while the request ran: charge actual usage.
      await connection.execute("UPDATE api_keys SET quota_month_tokens=CASE WHEN quota_month=TO_CHAR(CURRENT_TIMESTAMP,'YYYY-MM') THEN quota_month_tokens+? ELSE ? END,quota_month=TO_CHAR(CURRENT_TIMESTAMP,'YYYY-MM') WHERE id=?", [promptTokens + completionTokens, promptTokens + completionTokens, input.keyId]);
    }
    if (reservation) {
      const actualTokens = promptTokens + completionTokens;
      await connection.execute("UPDATE api_keys SET quota_month_tokens=CASE WHEN quota_month=TO_CHAR(CURRENT_TIMESTAMP,'YYYY-MM') THEN GREATEST(quota_month_tokens-?,0)+? ELSE ? END WHERE id=?", [Number(reservation.reserved_tokens), actualTokens, actualTokens, reservation.api_key_id]);
      await connection.execute("DELETE FROM api_key_quota_reservations WHERE request_id=?", [input.requestId]);
    }
  });
}
