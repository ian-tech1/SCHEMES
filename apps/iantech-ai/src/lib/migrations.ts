export const EXPECTED_MIGRATIONS = [
  "0001_initial.sql","0002_local_auth.sql","0003_keys_billing_analytics.sql",
  "0004_providers.sql","0005_documents_education.sql","0006_knowledge_users.sql",
  "0007_idempotency_webhooks.sql",
] as const;
export function schemaStatus(applied: string[]) {
  const set = new Set(applied);
  const missing = EXPECTED_MIGRATIONS.filter((m) => !set.has(m));
  const version = EXPECTED_MIGRATIONS.filter((m) => set.has(m)).at(-1)?.slice(0, 4) ?? "none";
  return { version, applied: EXPECTED_MIGRATIONS.filter((m) => set.has(m)), missing, upToDate: missing.length === 0 };
}
