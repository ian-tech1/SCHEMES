import { rows } from "@/lib/db";

// Estimates are intentionally conservative defaults and can be replaced by model-specific pricing metadata.
const DEFAULT_PRICE_PER_MILLION = { input: 0.5, output: 1.5 };
export function estimateCostUsd(model: string, promptTokens: number, completionTokens: number): number {
  const lower = model.toLowerCase();
  const price = lower.includes("gpt-4o") ? { input: 2.5, output: 10 } : lower.includes("gpt-4.1") ? { input: 2, output: 8 } : DEFAULT_PRICE_PER_MILLION;
  return Number(((promptTokens * price.input + completionTokens * price.output) / 1_000_000).toFixed(8));
}

export async function dashboardStats() {
  const [totals] = await rows<{ requests: number; active_keys: number; tokens: number; cost: string | number; failures: number; users: number }>(
    `SELECT
      (SELECT COUNT(*) FROM usage_events) AS requests,
      (SELECT COUNT(*) FROM api_keys WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)) AS active_keys,
      (SELECT COALESCE(SUM(prompt_tokens+completion_tokens),0) FROM usage_events) AS tokens,
      (SELECT COALESCE(SUM(estimated_cost_usd),0) FROM usage_events) AS cost,
      (SELECT COUNT(*) FROM usage_events WHERE success=0) AS failures,
      (SELECT COUNT(*) FROM app_users) AS users`,
  );
  const daily = await rows<{ day: string; requests: number; tokens: number; cost: string | number }>(
    "SELECT DATE(created_at) AS day,COUNT(*) AS requests,SUM(prompt_tokens+completion_tokens) AS tokens,SUM(estimated_cost_usd) AS cost FROM usage_events WHERE created_at>=CURRENT_DATE-INTERVAL '13 days' GROUP BY DATE(created_at) ORDER BY day",
  );
  const providers = await rows<{ provider: string; model: string; requests: number }>(
    "SELECT provider,model,COUNT(*) AS requests FROM usage_events GROUP BY provider,model ORDER BY requests DESC LIMIT 6",
  );
  return { totals: { requests: Number(totals?.requests || 0), activeKeys: Number(totals?.active_keys || 0), tokens: Number(totals?.tokens || 0), estimatedCostUsd: Number(totals?.cost || 0), failures: Number(totals?.failures || 0), users: Number(totals?.users || 0) }, daily: daily.map((row) => ({ ...row, requests: Number(row.requests), tokens: Number(row.tokens), cost: Number(row.cost) })), providers };
}
