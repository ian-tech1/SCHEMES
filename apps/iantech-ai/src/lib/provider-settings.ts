import { rows, execute } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { assertSafeProviderBaseUrl } from "@/lib/provider-network";

export async function saveProvider(input: { provider: string; label: string; baseUrl: string; apiKey: string; models: string[]; defaultModel: string; failoverPriority?: number }, actor: string) {
  const provider = input.provider.trim().toLowerCase();
  if (provider !== "openai-compatible") throw new Error("This release supports OpenAI-compatible providers; other adapters are not active yet.");
  const apiKey = input.apiKey.trim();
  if (/^ITAI_/i.test(apiKey)) throw new Error("This is an IAN TECH platform API key. Enter an upstream provider key here, such as an OpenAI-compatible provider key; keep ITAI_ keys for your API clients and Playground requests.");
  const label = input.label.trim().slice(0, 120);
  const url = assertSafeProviderBaseUrl(input.baseUrl || "https://api.openai.com/v1");
  const failoverPriority = input.failoverPriority ?? 100;
  if (!Number.isInteger(failoverPriority) || failoverPriority < 1 || failoverPriority > 1000) throw new Error("Failover priority must be between 1 and 1,000.");
  const models = [...new Set(input.models.map((model) => model.trim()).filter(Boolean))].slice(0, 80);
  if (!label || apiKey.length < 12 || !models.length || !models.includes(input.defaultModel)) throw new Error("Provide a label, valid API key, at least one model, and a default model from the list.");
  const encrypted = encryptSecret(apiKey);
  await execute(
    "INSERT INTO provider_settings (provider,label,base_url,encrypted_api_key,models,default_model,failover_priority,created_by) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (provider,label) DO UPDATE SET base_url=EXCLUDED.base_url,encrypted_api_key=EXCLUDED.encrypted_api_key,models=EXCLUDED.models,default_model=EXCLUDED.default_model,failover_priority=EXCLUDED.failover_priority,enabled=1,created_by=EXCLUDED.created_by,updated_at=CURRENT_TIMESTAMP",
    [provider, label, url.toString().replace(/\/$/, ""), encrypted, JSON.stringify(models), input.defaultModel, failoverPriority, actor],
  );
  await audit("provider.saved", actor, "provider", label, { provider, label, models, defaultModel: input.defaultModel, failoverPriority });
}

export async function providerList() {
  return rows("SELECT id,provider,label,base_url,models,default_model,enabled,failover_priority,created_at,updated_at FROM provider_settings ORDER BY failover_priority,id");
}

export async function removeProvider(id: number, actor: string) {
  const result = await execute("DELETE FROM provider_settings WHERE id=?", [id]);
  if (!result.affectedRows) throw new Error("Provider configuration not found.");
  await audit("provider.removed", actor, "provider", String(id));
}
