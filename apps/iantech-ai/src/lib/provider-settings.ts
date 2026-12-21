import { rows, execute } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { assertSafeProviderBaseUrl } from "@/lib/provider-network";
import { loadProviders } from "@/lib/provider";
import { DEFAULT_BASE_URLS } from "@/lib/providers/presets";
import { inferCapabilities, inferTasks } from "@/lib/providers/routing";
import {
  PROVIDER_TASKS, PROVIDER_TYPES,
  type DiscoveredModel, type ModelMeta, type ProviderConfig, type ProviderConfigOptions, type ProviderTask, type ProviderType,
} from "@/lib/providers/types";

/**
 * Admin-side provider configuration: validation, encrypted credential storage,
 * per-model metadata sync, enable/disable and discovery persistence.
 * Credentials are encrypted with the existing AES-256-GCM helper and are
 * never returned by any function here.
 */

export type ModelMetaInput = {
  model: string;
  displayName?: string;
  tasks?: ProviderTask[];
  capabilities?: Partial<ModelMeta["capabilities"]>;
  pricing?: ModelMeta["pricing"];
  priority?: number;
  isDefault?: boolean;
  enabled?: boolean;
  contextWindow?: number;
  maxOutputTokens?: number;
};

export type SaveProviderInput = {
  provider: string;
  label: string;
  baseUrl?: string;
  /** Optional when updating an existing provider with the same type+label. */
  apiKey?: string;
  models: string[];
  defaultModel: string;
  failoverPriority?: number;
  enabled?: boolean;
  config?: ProviderConfigOptions;
  modelMeta?: ModelMetaInput[];
};

const FORBIDDEN_HEADERS = new Set(["authorization", "x-api-key", "x-goog-api-key", "cookie", "host", "content-length"]);

export function validateProviderConfig(config: ProviderConfigOptions | undefined): ProviderConfigOptions {
  if (!config) return {};
  const clean: ProviderConfigOptions = {};
  if (config.anthropicVersion) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(config.anthropicVersion)) throw new Error("anthropicVersion must look like 2023-06-01.");
    clean.anthropicVersion = config.anthropicVersion;
  }
  if (config.apiVersion) {
    if (!/^[a-z0-9]+$/i.test(config.apiVersion)) throw new Error("apiVersion must be a simple version segment such as v1beta.");
    clean.apiVersion = config.apiVersion;
  }
  for (const key of ["organization", "project"] as const) {
    if (config[key]) clean[key] = String(config[key]).slice(0, 200);
  }
  if (config.extraHeaders) {
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(config.extraHeaders).slice(0, 10)) {
      const normalized = name.trim().toLowerCase();
      if (!/^[a-z0-9-]+$/.test(normalized)) throw new Error(`Invalid extra header name "${name}".`);
      if (FORBIDDEN_HEADERS.has(normalized)) throw new Error(`Extra header "${name}" is not allowed; credentials are managed separately.`);
      headers[normalized] = String(value).slice(0, 500);
    }
    if (Object.keys(headers).length) clean.extraHeaders = headers;
  }
  return clean;
}

export type ValidatedProvider = {
  type: ProviderType;
  label: string;
  baseUrl: string;
  apiKey?: string;
  models: string[];
  defaultModel: string;
  failoverPriority: number;
  config: ProviderConfigOptions;
  modelMeta: ModelMetaInput[];
};

/** Pure validation shared by save/update/test-before-save. */
export function validateProviderInput(input: SaveProviderInput, options: { requireApiKey?: boolean } = {}): ValidatedProvider {
  const type = input.provider.trim().toLowerCase() as ProviderType;
  if (!PROVIDER_TYPES.includes(type)) {
    throw new Error(`Provider type must be one of: ${PROVIDER_TYPES.join(", ")}.`);
  }
  const apiKey = input.apiKey?.trim() || undefined;
  if (apiKey && /^ITAI_/i.test(apiKey)) {
    throw new Error("This is an IAN TECH platform API key. Enter an upstream provider key here; keep ITAI_ keys for your API clients and Playground requests.");
  }
  if ((options.requireApiKey ?? false) && (!apiKey || apiKey.length < 12)) throw new Error("Provide a valid upstream API key (at least 12 characters).");
  if (apiKey && apiKey.length < 12) throw new Error("Provide a valid upstream API key (at least 12 characters), or leave it blank to keep the saved key.");
  const label = input.label.trim().slice(0, 120);
  if (label.length < 2) throw new Error("Provide a provider label of at least 2 characters.");
  const url = assertSafeProviderBaseUrl(input.baseUrl?.trim() || DEFAULT_BASE_URLS[type]);
  const failoverPriority = input.failoverPriority ?? 100;
  if (!Number.isInteger(failoverPriority) || failoverPriority < 1 || failoverPriority > 1000) throw new Error("Failover priority must be between 1 and 1,000.");
  const models = [...new Set((input.models || []).map((model) => model.trim()).filter(Boolean))].slice(0, 200);
  if (!models.length) throw new Error("Provide at least one enabled model ID.");
  if (!models.includes(input.defaultModel)) throw new Error("The default model must be one of the enabled model IDs.");
  const modelMeta = (input.modelMeta || []).filter((entry) => models.includes(entry.model)).map((entry) => {
    const tasks = entry.tasks?.filter((task) => PROVIDER_TASKS.includes(task));
    for (const price of [entry.pricing?.inputPerMillion, entry.pricing?.outputPerMillion, entry.pricing?.embeddingPerMillion, entry.pricing?.imagePerUnit]) {
      if (price !== undefined && (!Number.isFinite(price) || price < 0 || price > 100_000)) throw new Error(`Invalid pricing for model "${entry.model}".`);
    }
    return { ...entry, tasks, priority: entry.priority === undefined ? undefined : Math.min(1000, Math.max(1, Math.round(entry.priority))) };
  });
  return {
    type,
    label,
    baseUrl: url.toString().replace(/\/$/, ""),
    apiKey,
    models,
    defaultModel: input.defaultModel,
    failoverPriority,
    config: validateProviderConfig(input.config),
    modelMeta,
  };
}

/** Build an unsaved ProviderConfig for test/discover before saving. */
export function transientProviderConfig(input: SaveProviderInput): ProviderConfig {
  const validated = validateProviderInput(
    { ...input, models: input.models?.length ? input.models : [input.defaultModel || "default"], defaultModel: input.defaultModel || input.models?.[0] || "default" },
    { requireApiKey: true },
  );
  return {
    id: 0,
    type: validated.type,
    provider: validated.type,
    label: validated.label,
    baseUrl: validated.baseUrl,
    apiKey: validated.apiKey!,
    models: validated.models,
    defaultModel: validated.defaultModel,
    failoverPriority: validated.failoverPriority,
    enabled: true,
    config: validated.config,
    modelMeta: [],
    health: { status: "unknown", consecutiveFailures: 0, cooldownUntil: null, lastCheckedAt: null, lastError: "", lastLatencyMs: null, totalRequests: 0, totalErrors: 0, totalLatencyMs: 0 },
  };
}

async function syncModelMeta(providerId: number, validated: ValidatedProvider): Promise<void> {
  try {
    for (const model of validated.models) {
      const entry = validated.modelMeta.find((item) => item.model === model);
      const tasks = entry?.tasks?.length ? entry.tasks : inferTasks(model, validated.type);
      const capabilities = { ...inferCapabilities(model, validated.type), ...(entry?.capabilities || {}) };
      await execute(
        `INSERT INTO provider_models (provider_id,model_id,display_name,tasks,capabilities,input_price_per_million,output_price_per_million,embedding_price_per_million,image_price_per_unit,context_window,max_output_tokens,priority,is_default,enabled,source)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'manual')
         ON CONFLICT (provider_id,model_id) DO UPDATE SET display_name=EXCLUDED.display_name,tasks=EXCLUDED.tasks,capabilities=EXCLUDED.capabilities,
           input_price_per_million=EXCLUDED.input_price_per_million,output_price_per_million=EXCLUDED.output_price_per_million,
           embedding_price_per_million=EXCLUDED.embedding_price_per_million,image_price_per_unit=EXCLUDED.image_price_per_unit,
           context_window=EXCLUDED.context_window,max_output_tokens=EXCLUDED.max_output_tokens,priority=EXCLUDED.priority,
           is_default=EXCLUDED.is_default,enabled=EXCLUDED.enabled,source='manual',updated_at=CURRENT_TIMESTAMP`,
        [providerId, model, entry?.displayName || "", JSON.stringify(tasks), JSON.stringify(capabilities),
         entry?.pricing?.inputPerMillion ?? null, entry?.pricing?.outputPerMillion ?? null,
         entry?.pricing?.embeddingPerMillion ?? null, entry?.pricing?.imagePerUnit ?? null,
         entry?.contextWindow ?? null, entry?.maxOutputTokens ?? null, entry?.priority ?? 100,
         entry?.isDefault || model === validated.defaultModel ? 1 : 0, entry?.enabled === false ? 0 : 1],
      );
    }
    // Models removed from the allowlist are disabled, not deleted, so pricing
    // history survives if they are re-enabled later.
    const placeholders = validated.models.map(() => "?").join(",");
    await execute(
      `UPDATE provider_models SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE provider_id=? AND model_id NOT IN (${placeholders})`,
      [providerId, ...validated.models],
    );
  } catch { /* Migration 0004 pending: allowlist JSON still saved. */ }
}

export async function saveProvider(input: SaveProviderInput, actor: string): Promise<{ id: number }> {
  const existing = (await rows<{ id: number }>("SELECT id FROM provider_settings WHERE provider=? AND label=? LIMIT 1", [input.provider.trim().toLowerCase(), input.label.trim()]))[0];
  const validated = validateProviderInput(input, { requireApiKey: !existing });
  const encrypted = validated.apiKey ? encryptSecret(validated.apiKey) : null;
  let id = Number(existing?.id || 0);
  const enabled = input.enabled === false ? 0 : 1;
  if (existing) {
    // UPDATE (not INSERT ... ON CONFLICT) so omitting the key keeps the
    // stored credential instead of proposing a NULL encrypted_api_key.
    try {
      await execute(
        `UPDATE provider_settings SET base_url=?,encrypted_api_key=COALESCE(?,encrypted_api_key),models=?,
           default_model=?,failover_priority=?,enabled=?,config=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [validated.baseUrl, encrypted, JSON.stringify(validated.models), validated.defaultModel,
         validated.failoverPriority, enabled, JSON.stringify(validated.config), id],
      );
    } catch {
      // Migration 0004 pending (no config column yet).
      await execute(
        `UPDATE provider_settings SET base_url=?,encrypted_api_key=COALESCE(?,encrypted_api_key),models=?,
           default_model=?,failover_priority=?,enabled=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [validated.baseUrl, encrypted, JSON.stringify(validated.models), validated.defaultModel,
         validated.failoverPriority, enabled, id],
      );
    }
  } else {
    if (!encrypted) throw new Error("Provide a valid upstream API key.");
    try {
      const result = await execute(
        `INSERT INTO provider_settings (provider,label,base_url,encrypted_api_key,models,default_model,failover_priority,enabled,config,created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`,
        [validated.type, validated.label, validated.baseUrl, encrypted, JSON.stringify(validated.models), validated.defaultModel,
         validated.failoverPriority, enabled, JSON.stringify(validated.config), actor],
      );
      id = Number(result.insertId || 0);
    } catch {
      await execute(
        `INSERT INTO provider_settings (provider,label,base_url,encrypted_api_key,models,default_model,failover_priority,enabled,created_by)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [validated.type, validated.label, validated.baseUrl, encrypted, JSON.stringify(validated.models), validated.defaultModel,
         validated.failoverPriority, enabled, actor],
      );
    }
    if (!id) {
      const saved = (await rows<{ id: number }>("SELECT id FROM provider_settings WHERE provider=? AND label=? LIMIT 1", [validated.type, validated.label]))[0];
      id = Number(saved?.id || 0);
    }
  }
  await syncModelMeta(id, validated);
  await audit("provider.saved", actor, "provider", String(id), {
    provider: validated.type, label: validated.label, models: validated.models,
    defaultModel: validated.defaultModel, failoverPriority: validated.failoverPriority,
    credentialRotated: Boolean(validated.apiKey),
  });
  return { id };
}

export type UpdateProviderInput = Partial<SaveProviderInput> & { enabled?: boolean };

export async function updateProvider(id: number, patch: UpdateProviderInput, actor: string): Promise<void> {
  const providers = await loadProviders({ enabledOnly: false });
  const current = providers.find((provider) => provider.id === id);
  if (!current) throw Object.assign(new Error("Provider configuration not found."), { status: 404 });
  const nextLabel = patch.label ?? current.label;
  const nextType = patch.provider ?? current.type;
  if ((nextLabel !== current.label || nextType !== current.type)
      && providers.some((provider) => provider.id !== id && provider.label === nextLabel && provider.type === nextType)) {
    throw Object.assign(new Error("Another provider already uses that type and label."), { status: 409 });
  }
  if (patch.enabled !== undefined && Object.keys(patch).length === 1) {
    await setProviderEnabled(id, patch.enabled, actor);
    return;
  }
  await saveProvider({
    provider: patch.provider ?? current.type,
    label: patch.label ?? current.label,
    baseUrl: patch.baseUrl ?? current.baseUrl,
    apiKey: patch.apiKey,
    models: patch.models ?? current.models,
    defaultModel: patch.defaultModel ?? current.defaultModel,
    failoverPriority: patch.failoverPriority ?? current.failoverPriority,
    enabled: patch.enabled ?? current.enabled,
    config: patch.config ?? current.config,
    modelMeta: patch.modelMeta ?? current.modelMeta.map((meta) => ({
      model: meta.model, displayName: meta.displayName, tasks: meta.tasks, capabilities: meta.capabilities,
      pricing: meta.pricing, priority: meta.priority, isDefault: meta.isDefault, enabled: meta.enabled,
      contextWindow: meta.contextWindow, maxOutputTokens: meta.maxOutputTokens,
    })),
  }, actor);
  // saveProvider upserts by type+label; if the label/type changed it created a
  // new row, so remove the old one to make this a true update.
  const after = await loadProviders({ enabledOnly: false });
  const renamed = after.find((provider) => provider.label === (patch.label ?? current.label) && provider.type === (patch.provider ?? current.type));
  if (renamed && renamed.id !== id) await removeProvider(id, actor);
}

export async function setProviderEnabled(id: number, enabled: boolean, actor: string): Promise<void> {
  const result = await execute("UPDATE provider_settings SET enabled=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [enabled ? 1 : 0, id]);
  if (!result.affectedRows) throw Object.assign(new Error("Provider configuration not found."), { status: 404 });
  await audit(enabled ? "provider.enabled" : "provider.paused", actor, "provider", String(id));
}

/** Admin list view: configuration + model metadata + health, never credentials. */
export async function providerList() {
  const providers = await loadProviders({ enabledOnly: false });
  return providers.map((provider) => ({
    id: provider.id,
    provider: provider.type,
    label: provider.label,
    base_url: provider.baseUrl,
    models: provider.models,
    default_model: provider.defaultModel,
    enabled: provider.enabled ? 1 : 0,
    failover_priority: provider.failoverPriority,
    config: provider.config,
    model_meta: provider.models.map((model) => {
      const meta = provider.modelMeta.find((entry) => entry.model === model);
      return meta ? {
        model: meta.model, displayName: meta.displayName, tasks: meta.tasks, capabilities: meta.capabilities,
        pricing: meta.pricing, priority: meta.priority, isDefault: meta.isDefault, enabled: meta.enabled,
        contextWindow: meta.contextWindow, maxOutputTokens: meta.maxOutputTokens, source: meta.source,
      } : {
        model, tasks: inferTasks(model, provider.type), capabilities: inferCapabilities(model, provider.type),
        pricing: {}, priority: 100, isDefault: model === provider.defaultModel, enabled: true, source: "inferred" as const,
      };
    }),
    health: {
      status: provider.enabled ? provider.health.status : "paused",
      lastCheckedAt: provider.health.lastCheckedAt,
      lastError: provider.health.lastError,
      lastLatencyMs: provider.health.lastLatencyMs,
      avgLatencyMs: provider.health.totalRequests ? Math.round(provider.health.totalLatencyMs / provider.health.totalRequests) : null,
      totalRequests: provider.health.totalRequests,
      totalErrors: provider.health.totalErrors,
      errorRate: provider.health.totalRequests ? Number((provider.health.totalErrors / provider.health.totalRequests).toFixed(4)) : 0,
      consecutiveFailures: provider.health.consecutiveFailures,
      cooldownUntil: provider.health.cooldownUntil,
    },
  }));
}

export async function getProviderConfig(id: number): Promise<ProviderConfig> {
  const providers = await loadProviders({ enabledOnly: false });
  const provider = providers.find((entry) => entry.id === id);
  if (!provider) throw Object.assign(new Error("Provider configuration not found."), { status: 404 });
  return provider;
}

/**
 * Persist discovered models as provider_models rows (source=discovered).
 * Existing manual pricing/priority is preserved; discovery only fills
 * capability/context facts and never enables a model by itself unless
 * `enable` is set, in which case the allowlist is extended too.
 */
export async function syncDiscoveredModels(
  provider: ProviderConfig,
  discovered: DiscoveredModel[],
  options: { enable?: boolean } = {},
): Promise<{ synced: number; enabled: number }> {
  let synced = 0;
  for (const model of discovered.slice(0, 500)) {
    const tasks = model.tasks?.length ? model.tasks : inferTasks(model.id, provider.type);
    const capabilities = { ...inferCapabilities(model.id, provider.type), ...(model.capabilities || {}) };
    const alreadyEnabled = provider.models.includes(model.id);
    try {
      await execute(
        `INSERT INTO provider_models (provider_id,model_id,display_name,tasks,capabilities,context_window,max_output_tokens,priority,is_default,enabled,source,discovered_at)
         VALUES (?,?,?,?,?,?,?,?,?,?, 'discovered', CURRENT_TIMESTAMP)
         ON CONFLICT (provider_id,model_id) DO UPDATE SET
           display_name=CASE WHEN EXCLUDED.display_name<>'' THEN EXCLUDED.display_name ELSE provider_models.display_name END,
           tasks=EXCLUDED.tasks,capabilities=EXCLUDED.capabilities,
           context_window=COALESCE(EXCLUDED.context_window,provider_models.context_window),
           max_output_tokens=COALESCE(EXCLUDED.max_output_tokens,provider_models.max_output_tokens),
           enabled=CASE WHEN ? THEN 1 ELSE provider_models.enabled END,
           discovered_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP`,
        [provider.id, model.id, model.displayName || "", JSON.stringify(tasks), JSON.stringify(capabilities),
         model.contextWindow ?? null, model.maxOutputTokens ?? null, 100,
         model.id === provider.defaultModel ? 1 : 0, alreadyEnabled || options.enable ? 1 : 0,
         options.enable ? 1 : 0],
      );
      synced++;
    } catch { /* Migration 0004 pending: discovery result is still returned. */ }
  }
  let enabled = 0;
  if (options.enable && discovered.length) {
    const models = [...new Set([...provider.models, ...discovered.map((model) => model.id)])].slice(0, 200);
    await execute("UPDATE provider_settings SET models=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [JSON.stringify(models), provider.id]);
    enabled = models.length - provider.models.length;
  }
  return { synced, enabled };
}

export async function removeProvider(id: number, actor: string) {
  const result = await execute("DELETE FROM provider_settings WHERE id=?", [id]);
  if (!result.affectedRows) throw Object.assign(new Error("Provider configuration not found."), { status: 404 });
  await audit("provider.removed", actor, "provider", String(id));
}
