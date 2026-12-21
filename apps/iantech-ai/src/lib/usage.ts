import { rows } from "@/lib/db";

// Estimates are intentionally conservative defaults and can be replaced by model-specific pricing metadata.
const DEFAULT_PRICE_PER_MILLION = { input: 0.5, output: 1.5 };
export function estimateCostUsd(model: string, promptTokens: number, completionTokens: number): number {
  const lower = model.toLowerCase();
  const price = lower.includes("gpt-4o") ? { input: 2.5, output: 10 } : lower.includes("gpt-4.1") ? { input: 2, output: 8 } : DEFAULT_PRICE_PER_MILLION;
  return Number(((promptTokens * price.input + completionTokens * price.output) / 1_000_000).toFixed(8));
}

/**
 * Whether migration 0003 (key policy columns, applications, billing tables,
 * usage_events.duration_ms) has been applied. Cached for 60s so code can
 * degrade gracefully when it ships ahead of the schema, and picks the schema
 * up without a restart once `db:migrate` has run.
 */
let schemaCache: { value: boolean; checkedAt: number } | null = null;
export async function hasSliceASchema(): Promise<boolean> {
  if (schemaCache && Date.now() - schemaCache.checkedAt < 60_000) return schemaCache.value;
  let value = false;
  try {
    const found = await rows<{ n: number }>(
      `SELECT COUNT(*) AS n FROM information_schema.columns
        WHERE table_name = 'usage_events' AND column_name = 'duration_ms'`,
    );
    value = Number(found[0]?.n || 0) > 0;
  } catch {
    value = false;
  }
  schemaCache = { value, checkedAt: Date.now() };
  return value;
}

export function resetSliceASchemaCache() {
  schemaCache = null;
}

export function isMissingSchemaError(error: unknown): boolean {
  const code = String((error as { code?: unknown })?.code || "");
  return code === "42P01" || code === "42703";
}

export type BreakdownRow = {
  label: string;
  requests: number;
  failures: number;
  errorRate: number;
  tokens: number;
  costUsd: number;
  avgDurationMs: number | null;
};

type RawBreakdown = {
  label: string | null;
  requests: number;
  failures: number;
  tokens: number;
  cost: string | number;
  avg_duration_ms: string | number | null;
};

function normalizeBreakdown(raw: RawBreakdown[]): BreakdownRow[] {
  return raw.map((row) => {
    const requests = Number(row.requests || 0);
    const failures = Number(row.failures || 0);
    return {
      label: row.label || "(none)",
      requests,
      failures,
      errorRate: requests ? Number((failures / requests).toFixed(4)) : 0,
      tokens: Number(row.tokens || 0),
      costUsd: Number(row.cost || 0),
      avgDurationMs: row.avg_duration_ms == null ? null : Math.round(Number(row.avg_duration_ms)),
    };
  });
}

export function clampDays(value: unknown, fallback = 30): number {
  const days = Math.floor(Number(value));
  if (!Number.isFinite(days) || days < 1) return fallback;
  return Math.min(days, 365);
}

export async function dashboardStats(days = 14) {
  const window = clampDays(days, 14);
  const extended = await hasSliceASchema();
  const latencySelect = extended
    ? `, (SELECT AVG(duration_ms) FROM usage_events WHERE duration_ms IS NOT NULL AND created_at >= CURRENT_DATE - INTERVAL '${window - 1} days') AS avg_duration_ms,
         (SELECT PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration_ms) FROM usage_events WHERE duration_ms IS NOT NULL AND created_at >= CURRENT_DATE - INTERVAL '${window - 1} days') AS p95_duration_ms,
         (SELECT COUNT(*) FROM applications) AS applications`
    : `, NULL AS avg_duration_ms, NULL AS p95_duration_ms, 0 AS applications`;
  const [totals] = await rows<{
    requests: number; active_keys: number; tokens: number; cost: string | number; failures: number; users: number;
    avg_duration_ms: string | number | null; p95_duration_ms: string | number | null; applications: number;
  }>(
    `SELECT
      (SELECT COUNT(*) FROM usage_events) AS requests,
      (SELECT COUNT(*) FROM api_keys WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)) AS active_keys,
      (SELECT COALESCE(SUM(prompt_tokens+completion_tokens),0) FROM usage_events) AS tokens,
      (SELECT COALESCE(SUM(estimated_cost_usd),0) FROM usage_events) AS cost,
      (SELECT COUNT(*) FROM usage_events WHERE success=0) AS failures,
      (SELECT COUNT(*) FROM app_users) AS users
      ${latencySelect}`,
  );
  const daily = await rows<{ day: string; requests: number; tokens: number; cost: string | number; failures: number; avg_duration_ms: string | number | null }>(
    `SELECT DATE(created_at) AS day,COUNT(*) AS requests,SUM(prompt_tokens+completion_tokens) AS tokens,
            SUM(estimated_cost_usd) AS cost,SUM(CASE WHEN success=0 THEN 1 ELSE 0 END) AS failures,
            ${extended ? "AVG(duration_ms)" : "NULL"} AS avg_duration_ms
       FROM usage_events WHERE created_at>=CURRENT_DATE-INTERVAL '${window - 1} days'
      GROUP BY DATE(created_at) ORDER BY day`,
  );
  const providers = await rows<{ provider: string; model: string; requests: number }>(
    "SELECT provider,model,COUNT(*) AS requests FROM usage_events GROUP BY provider,model ORDER BY requests DESC LIMIT 6",
  );
  const requests = Number(totals?.requests || 0);
  const failures = Number(totals?.failures || 0);
  return {
    totals: {
      requests,
      activeKeys: Number(totals?.active_keys || 0),
      tokens: Number(totals?.tokens || 0),
      estimatedCostUsd: Number(totals?.cost || 0),
      failures,
      errorRate: requests ? Number((failures / requests).toFixed(4)) : 0,
      users: Number(totals?.users || 0),
      applications: Number(totals?.applications || 0),
      avgDurationMs: totals?.avg_duration_ms == null ? null : Math.round(Number(totals.avg_duration_ms)),
      p95DurationMs: totals?.p95_duration_ms == null ? null : Math.round(Number(totals.p95_duration_ms)),
      schemaReady: extended,
    },
    daily: daily.map((row) => ({
      day: typeof row.day === "string" ? row.day.slice(0, 10) : new Date(row.day).toISOString().slice(0, 10),
      requests: Number(row.requests),
      tokens: Number(row.tokens),
      cost: Number(row.cost),
      failures: Number(row.failures || 0),
      avgDurationMs: row.avg_duration_ms == null ? null : Math.round(Number(row.avg_duration_ms)),
    })),
    providers: providers.map((row) => ({ ...row, requests: Number(row.requests) })),
  };
}

export async function analyticsBreakdowns(days = 30, apiKeyId?: string) {
  const window = clampDays(days, 30);
  const extended = await hasSliceASchema();
  const latency = extended ? "AVG(duration_ms)" : "NULL";
  const scope = apiKeyId ? "AND api_key_id=?" : "";
  const params = apiKeyId ? [apiKeyId] : [];
  const base = `FROM usage_events WHERE created_at>=CURRENT_DATE-INTERVAL '${window - 1} days' ${scope}`;
  const metrics = `COUNT(*) AS requests, SUM(CASE WHEN success=0 THEN 1 ELSE 0 END) AS failures,
    COALESCE(SUM(prompt_tokens+completion_tokens),0) AS tokens,
    COALESCE(SUM(estimated_cost_usd),0) AS cost, ${latency} AS avg_duration_ms`;

  const [byKey, byProvider, byEndpoint, byModel, byApplication] = await Promise.all([
    rows<RawBreakdown>(
      `SELECT COALESCE((SELECT name FROM api_keys WHERE api_keys.id=usage_events.api_key_id), api_key_id) AS label, ${metrics}
         ${base} GROUP BY api_key_id ORDER BY requests DESC LIMIT 20`,
      params,
    ),
    rows<RawBreakdown>(`SELECT NULLIF(provider,'') AS label, ${metrics} ${base} GROUP BY provider ORDER BY requests DESC LIMIT 20`, params),
    rows<RawBreakdown>(`SELECT endpoint AS label, ${metrics} ${base} GROUP BY endpoint ORDER BY requests DESC LIMIT 20`, params),
    rows<RawBreakdown>(`SELECT NULLIF(model,'') AS label, ${metrics} ${base} GROUP BY model ORDER BY requests DESC LIMIT 20`, params),
    extended
      ? rows<RawBreakdown>(
          `SELECT COALESCE((SELECT name FROM applications WHERE applications.id=usage_events.application_id), application_id) AS label, ${metrics}
             ${base} GROUP BY application_id ORDER BY requests DESC LIMIT 20`,
          params,
        )
      : Promise.resolve([] as RawBreakdown[]),
  ]);
  return {
    days: window,
    byKey: normalizeBreakdown(byKey),
    byProvider: normalizeBreakdown(byProvider),
    byEndpoint: normalizeBreakdown(byEndpoint),
    byModel: normalizeBreakdown(byModel),
    byApplication: normalizeBreakdown(byApplication),
  };
}

export type UsageEventRow = {
  request_id: string;
  api_key_id: string | null;
  key_name?: string | null;
  application_id?: string | null;
  provider: string;
  model: string;
  endpoint: string;
  prompt_tokens: number;
  completion_tokens: number;
  estimated_cost_usd: string | number;
  success: number;
  error_code: string;
  duration_ms?: number | null;
  created_at: string;
};

export async function recentUsageEvents(options: { apiKeyId?: string; limit?: number; days?: number } = {}): Promise<UsageEventRow[]> {
  const extended = await hasSliceASchema();
  const limit = Math.min(5000, Math.max(1, Math.floor(options.limit || 50)));
  const window = clampDays(options.days ?? 90, 90);
  const params: unknown[] = [];
  let scope = "";
  if (options.apiKeyId) {
    scope = "AND usage_events.api_key_id=?";
    params.push(options.apiKeyId);
  }
  return rows<UsageEventRow>(
    `SELECT usage_events.request_id, usage_events.api_key_id,
            (SELECT name FROM api_keys WHERE api_keys.id=usage_events.api_key_id) AS key_name,
            ${extended ? "usage_events.application_id," : "NULL AS application_id,"}
            usage_events.provider, usage_events.model, usage_events.endpoint,
            usage_events.prompt_tokens, usage_events.completion_tokens,
            usage_events.estimated_cost_usd, usage_events.success, usage_events.error_code,
            ${extended ? "usage_events.duration_ms," : "NULL AS duration_ms,"}
            usage_events.created_at
       FROM usage_events
      WHERE usage_events.created_at>=CURRENT_DATE-INTERVAL '${window - 1} days' ${scope}
      ORDER BY usage_events.created_at DESC, usage_events.id DESC
      LIMIT ${limit}`,
    params,
  );
}

function csvCell(value: unknown): string {
  const text = value == null ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function usageEventsToCsv(events: UsageEventRow[]): string {
  const header = [
    "created_at", "request_id", "api_key_id", "key_name", "application_id", "endpoint",
    "provider", "model", "prompt_tokens", "completion_tokens", "total_tokens",
    "estimated_cost_usd", "success", "error_code", "duration_ms",
  ];
  const lines = events.map((event) =>
    [
      typeof event.created_at === "string" ? event.created_at : new Date(event.created_at).toISOString(),
      event.request_id,
      event.api_key_id || "",
      event.key_name || "",
      event.application_id || "",
      event.endpoint,
      event.provider,
      event.model,
      Number(event.prompt_tokens || 0),
      Number(event.completion_tokens || 0),
      Number(event.prompt_tokens || 0) + Number(event.completion_tokens || 0),
      Number(event.estimated_cost_usd || 0),
      Number(event.success) ? "true" : "false",
      event.error_code || "",
      event.duration_ms == null ? "" : Number(event.duration_ms),
    ].map(csvCell).join(","),
  );
  return [header.join(","), ...lines].join("\n") + "\n";
}
