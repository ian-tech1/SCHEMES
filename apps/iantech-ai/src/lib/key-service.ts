import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { rows, execute } from "@/lib/db";
import { hashPlatformKey, newPlatformApiKey } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { hasSliceASchema } from "@/lib/usage";

export type ApiPermission = "chat:completions" | "generate:documents" | "models:read" | "usage:read" | "knowledge:search" | "embeddings:create" | "images:generate" | "education:generate";
export const ALLOWED_PERMISSIONS: ApiPermission[] = ["chat:completions", "generate:documents", "models:read", "usage:read", "knowledge:search", "embeddings:create", "images:generate", "education:generate"];
const ALLOWED = ALLOWED_PERMISSIONS;

// ---------------------------------------------------------------------------
// Pure key-policy helpers (unit-tested, no DB)
// ---------------------------------------------------------------------------

export function parseStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((item) => String(item).trim()).filter(Boolean);
    } catch { /* fall through to comma splitting */ }
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

/** Validate one IP or CIDR allowlist entry. Returns normalized entry or null. */
export function normalizeIpRule(raw: string): string | null {
  const entry = raw.trim();
  if (!entry) return null;
  const [address, prefixText, ...rest] = entry.split("/");
  if (rest.length > 0) return null;
  const version = isIP(address);
  if (!version) return null;
  if (prefixText === undefined) return address.toLowerCase();
  if (!/^\d{1,3}$/.test(prefixText)) return null;
  const prefix = Number(prefixText);
  const max = version === 4 ? 32 : 128;
  if (prefix < 0 || prefix > max) return null;
  return `${address.toLowerCase()}/${prefix}`;
}

export function validateIpAllowlist(entries: string[]): string[] {
  const normalized: string[] = [];
  for (const entry of entries) {
    const rule = normalizeIpRule(entry);
    if (!rule) throw new Error(`Invalid IP allowlist entry: ${entry.slice(0, 64)}. Use an IP address or CIDR range.`);
    if (!normalized.includes(rule)) normalized.push(rule);
  }
  if (normalized.length > 50) throw new Error("IP allowlist is limited to 50 entries.");
  return normalized;
}

function ipv4ToInt(address: string): number | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value >>> 0;
}

function ipv6ToBigInt(address: string): bigint | null {
  let text = address.toLowerCase();
  // Expand an embedded IPv4 tail, e.g. ::ffff:192.0.2.1
  const v4Tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Tail) {
    const v4 = ipv4ToInt(v4Tail[1]);
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    text = `${text.slice(0, text.length - v4Tail[1].length)}${hi}:${lo}`;
  }
  const [head, tail] = text.split("::");
  const headParts = head ? head.split(":").filter(Boolean) : [];
  const tailParts = tail ? tail.split(":").filter(Boolean) : [];
  if (text.includes("::") && headParts.length + tailParts.length > 8) return null;
  if (!text.includes("::") && headParts.length !== 8) return null;
  const missing = 8 - headParts.length - tailParts.length;
  const groups = [...headParts, ...Array(Math.max(0, missing)).fill("0"), ...tailParts];
  if (groups.length !== 8) return null;
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return value;
}

/** Strip an IPv4-mapped IPv6 prefix so ::ffff:1.2.3.4 matches 1.2.3.4 rules. */
export function normalizeClientIp(raw: string): string {
  const ip = raw.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4) return ip.slice(7);
  return ip;
}

export function ipMatchesRule(clientIp: string, rule: string): boolean {
  const ip = normalizeClientIp(clientIp);
  const normalizedRule = normalizeIpRule(rule);
  if (!normalizedRule || !isIP(ip)) return false;
  const [network, prefixText] = normalizedRule.split("/");
  const networkIp = normalizeClientIp(network);
  const ipVersion = isIP(ip);
  if (isIP(networkIp) !== ipVersion) return false;
  if (prefixText === undefined) return ip === networkIp;
  const prefix = Number(prefixText);
  if (ipVersion === 4) {
    const ipInt = ipv4ToInt(ip);
    const netInt = ipv4ToInt(networkIp);
    if (ipInt === null || netInt === null) return false;
    if (prefix === 0) return true;
    const mask = (0xffffffff << (32 - prefix)) >>> 0;
    return (ipInt & mask) === (netInt & mask);
  }
  const ipBig = ipv6ToBigInt(ip);
  const netBig = ipv6ToBigInt(networkIp);
  if (ipBig === null || netBig === null) return false;
  if (prefix === 0) return true;
  const shift = BigInt(128 - prefix);
  return ipBig >> shift === netBig >> shift;
}

/** Empty allowlist = any IP. Non-empty + unknown/unmatched IP = denied. */
export function isIpAllowed(clientIp: string | null, allowlist: string[]): boolean {
  if (!allowlist.length) return true;
  if (!clientIp) return false;
  return allowlist.some((rule) => ipMatchesRule(clientIp, rule));
}

/**
 * Client IP from proxy headers. On Vercel x-forwarded-for is set by the
 * platform; the first entry is the original client.
 */
export function clientIpFromRequest(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return normalizeClientIp(first);
  }
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return normalizeClientIp(real);
  const cf = request.headers.get("cf-connecting-ip")?.trim();
  if (cf) return normalizeClientIp(cf);
  return null;
}

/**
 * Model restriction check. Empty list = any model. Entries are exact model
 * ids, or prefixes ending in `*` (e.g. `gpt-4*`). Case-insensitive.
 * An unknown/empty requested model is allowed (nothing to check against);
 * callers that know the model must pass it to authenticateApiKey.
 */
export function isModelAllowed(model: string | null | undefined, allowedModels: string[]): boolean {
  if (!allowedModels.length) return true;
  if (!model) return true;
  const wanted = model.trim().toLowerCase();
  return allowedModels.some((entry) => {
    const rule = entry.trim().toLowerCase();
    if (!rule) return false;
    if (rule.endsWith("*")) return wanted.startsWith(rule.slice(0, -1));
    return wanted === rule;
  });
}

export function isProviderAllowed(provider: string | null | undefined, allowedProviders: string[]): boolean {
  if (!allowedProviders.length) return true;
  if (!provider) return true;
  const wanted = provider.trim().toLowerCase();
  return allowedProviders.some((entry) => entry.trim().toLowerCase() === wanted);
}

/** Sliding-window per-minute decision (pure). */
export function rateLimitDecision(input: {
  requestsInLastMinute: number;
  requestsPerMinute: number | null;
}): { allowed: boolean; remaining: number | null; retryAfterSeconds: number } {
  if (input.requestsPerMinute == null) return { allowed: true, remaining: null, retryAfterSeconds: 0 };
  const used = Math.max(0, Math.floor(input.requestsInLastMinute));
  const allowed = used < input.requestsPerMinute;
  return {
    allowed,
    remaining: Math.max(0, input.requestsPerMinute - used - (allowed ? 1 : 0)),
    retryAfterSeconds: allowed ? 0 : 60,
  };
}

export type KeyPolicyInput = {
  requestsPerMinute?: number | null;
  ipAllowlist?: string[];
  allowedModels?: string[];
  allowedProviders?: string[];
  applicationId?: string | null;
};

export function validateKeyPolicy(input: KeyPolicyInput): Required<KeyPolicyInput> {
  let requestsPerMinute: number | null = null;
  if (input.requestsPerMinute !== undefined && input.requestsPerMinute !== null) {
    if (!Number.isInteger(input.requestsPerMinute) || input.requestsPerMinute < 1 || input.requestsPerMinute > 100_000) {
      throw new Error("Per-minute rate limit must be between 1 and 100,000, or empty for no limit.");
    }
    requestsPerMinute = input.requestsPerMinute;
  }
  const allowedModels = parseStringList(input.allowedModels ?? []).map((m) => m.slice(0, 160));
  if (allowedModels.length > 100) throw new Error("Model restriction list is limited to 100 entries.");
  const allowedProviders = parseStringList(input.allowedProviders ?? []).map((p) => p.slice(0, 80));
  if (allowedProviders.length > 50) throw new Error("Provider restriction list is limited to 50 entries.");
  return {
    requestsPerMinute,
    ipAllowlist: validateIpAllowlist(parseStringList(input.ipAllowlist ?? [])),
    allowedModels,
    allowedProviders,
    applicationId: input.applicationId?.trim() ? input.applicationId.trim() : null,
  };
}

function validateCore(input: { name: string; permissions: ApiPermission[]; requestsPerDay: number; tokensPerMonth: number; expiresAt?: string | null }) {
  if (!input.name.trim()) throw new Error("Name this API key.");
  if (!input.permissions.length || input.permissions.some((permission) => !ALLOWED.includes(permission))) throw new Error("Select one or more supported permissions.");
  if (!Number.isInteger(input.requestsPerDay) || input.requestsPerDay < 1 || input.requestsPerDay > 100_000) throw new Error("Daily request limit must be between 1 and 100,000.");
  if (!Number.isInteger(input.tokensPerMonth) || input.tokensPerMonth < 1 || input.tokensPerMonth > 1_000_000_000) throw new Error("Monthly token limit is outside the allowed range.");
  if (input.expiresAt && (!Number.isFinite(Date.parse(input.expiresAt)) || Date.parse(input.expiresAt) <= Date.now())) throw new Error("Expiry must be a valid future date and time.");
}

function toDbTimestamp(value?: string | null): string | null {
  return value ? new Date(value).toISOString().slice(0, 19).replace("T", " ") : null;
}

async function assertApplicationExists(applicationId: string | null) {
  if (!applicationId) return;
  const found = await rows<{ id: string }>("SELECT id FROM applications WHERE id=? LIMIT 1", [applicationId]);
  if (!found.length) throw new Error("The selected application does not exist.");
}

// ---------------------------------------------------------------------------
// Key CRUD
// ---------------------------------------------------------------------------

export type CreateApiKeyInput = {
  name: string;
  permissions: ApiPermission[];
  requestsPerDay: number;
  tokensPerMonth: number;
  expiresAt?: string;
  actor: string;
} & KeyPolicyInput;

export async function createApiKey(input: CreateApiKeyInput) {
  validateCore(input);
  const policy = validateKeyPolicy(input);
  const expiresAt = toDbTimestamp(input.expiresAt);
  const { secret, prefix } = newPlatformApiKey();
  const id = randomUUID();
  const hash = hashPlatformKey(secret);
  const extended = await hasSliceASchema();
  if (extended) {
    await assertApplicationExists(policy.applicationId);
    await execute(
      `INSERT INTO api_keys (id,key_prefix,key_hash,name,permissions,requests_per_day,tokens_per_month,expires_at,created_by,
         application_id,requests_per_minute,ip_allowlist,allowed_models,allowed_providers)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, prefix, hash, input.name.trim().slice(0, 120), JSON.stringify(input.permissions), input.requestsPerDay,
       input.tokensPerMonth, expiresAt, input.actor, policy.applicationId, policy.requestsPerMinute,
       JSON.stringify(policy.ipAllowlist), JSON.stringify(policy.allowedModels), JSON.stringify(policy.allowedProviders)],
    );
  } else {
    if (policy.applicationId || policy.requestsPerMinute || policy.ipAllowlist.length || policy.allowedModels.length || policy.allowedProviders.length) {
      throw new Error("Key policy options need migration 0003. Run db:migrate first.");
    }
    await execute(
      "INSERT INTO api_keys (id,key_prefix,key_hash,name,permissions,requests_per_day,tokens_per_month,expires_at,created_by) VALUES (?,?,?,?,?,?,?,?,?)",
      [id, prefix, hash, input.name.trim().slice(0, 120), JSON.stringify(input.permissions), input.requestsPerDay, input.tokensPerMonth, expiresAt, input.actor],
    );
  }
  await audit("api_key.created", input.actor, "api_key", id, {
    name: input.name.trim(), permissions: input.permissions, prefix,
    applicationId: policy.applicationId, requestsPerMinute: policy.requestsPerMinute,
    ipAllowlist: policy.ipAllowlist, allowedModels: policy.allowedModels,
  });
  return {
    id, name: input.name.trim(), prefix, secret, permissions: input.permissions,
    requestsPerDay: input.requestsPerDay, tokensPerMonth: input.tokensPerMonth, expiresAt,
    applicationId: policy.applicationId, requestsPerMinute: policy.requestsPerMinute,
    ipAllowlist: policy.ipAllowlist, allowedModels: policy.allowedModels, allowedProviders: policy.allowedProviders,
  };
}

const KEY_COLUMNS_BASE =
  "id,key_prefix,name,permissions,requests_per_day,tokens_per_month,expires_at,revoked_at,last_used_at,created_at,created_by,quota_day,quota_daily_requests,quota_month,quota_month_tokens";
const KEY_COLUMNS_EXTENDED =
  `${KEY_COLUMNS_BASE},application_id,is_active,requests_per_minute,ip_allowlist,allowed_models,allowed_providers,rotated_at,updated_at,
   (SELECT name FROM applications WHERE applications.id=api_keys.application_id) AS application_name`;

export async function listApiKeys() {
  const extended = await hasSliceASchema();
  if (!extended) {
    const base = await rows<Record<string, unknown>>(`SELECT ${KEY_COLUMNS_BASE} FROM api_keys ORDER BY created_at DESC`);
    return base.map((row) => ({
      ...row, application_id: null, application_name: null, is_active: 1, requests_per_minute: null,
      ip_allowlist: [], allowed_models: [], allowed_providers: [], rotated_at: null,
    }));
  }
  return rows(`SELECT ${KEY_COLUMNS_EXTENDED} FROM api_keys ORDER BY created_at DESC`);
}

export async function getApiKey(id: string) {
  const extended = await hasSliceASchema();
  const found = await rows<Record<string, unknown>>(
    `SELECT ${extended ? KEY_COLUMNS_EXTENDED : KEY_COLUMNS_BASE} FROM api_keys WHERE id=? LIMIT 1`,
    [id],
  );
  return found[0] || null;
}

export type UpdateApiKeyInput = {
  name?: string;
  permissions?: ApiPermission[];
  requestsPerDay?: number;
  tokensPerMonth?: number;
  /** ISO timestamp, or null to clear expiry. */
  expiresAt?: string | null;
  isActive?: boolean;
} & KeyPolicyInput;

export async function updateApiKey(id: string, patch: UpdateApiKeyInput, actor: string) {
  const existing = await getApiKey(id);
  if (!existing) throw new Error("Key does not exist.");
  if (existing.revoked_at) throw new Error("A revoked key cannot be edited. Create a new key instead.");

  const merged = {
    name: patch.name ?? String(existing.name),
    permissions: (patch.permissions ?? parseStringList(existing.permissions)) as ApiPermission[],
    requestsPerDay: patch.requestsPerDay ?? Number(existing.requests_per_day),
    tokensPerMonth: patch.tokensPerMonth ?? Number(existing.tokens_per_month),
    expiresAt: patch.expiresAt === undefined
      ? (existing.expires_at ? new Date(existing.expires_at as string).toISOString() : undefined)
      : patch.expiresAt || undefined,
  };
  // Only validate expiry as "future" when the caller is changing it; an
  // already-expired key must still be editable (e.g. to extend it).
  validateCore({ ...merged, expiresAt: patch.expiresAt === undefined ? undefined : merged.expiresAt });

  const extended = await hasSliceASchema();
  const policy = validateKeyPolicy({
    requestsPerMinute: patch.requestsPerMinute === undefined
      ? (existing.requests_per_minute == null ? null : Number(existing.requests_per_minute))
      : patch.requestsPerMinute,
    ipAllowlist: patch.ipAllowlist ?? parseStringList(existing.ip_allowlist),
    allowedModels: patch.allowedModels ?? parseStringList(existing.allowed_models),
    allowedProviders: patch.allowedProviders ?? parseStringList(existing.allowed_providers),
    applicationId: patch.applicationId === undefined
      ? ((existing.application_id as string | null) ?? null)
      : patch.applicationId,
  });

  if (extended) {
    await assertApplicationExists(policy.applicationId);
    const isActive = patch.isActive === undefined ? Number(existing.is_active ?? 1) : patch.isActive ? 1 : 0;
    const result = await execute(
      `UPDATE api_keys SET name=?,permissions=?,requests_per_day=?,tokens_per_month=?,expires_at=?,
         application_id=?,is_active=?,requests_per_minute=?,ip_allowlist=?,allowed_models=?,allowed_providers=?,
         updated_at=CURRENT_TIMESTAMP
       WHERE id=? AND revoked_at IS NULL`,
      [merged.name.trim().slice(0, 120), JSON.stringify(merged.permissions), merged.requestsPerDay, merged.tokensPerMonth,
       toDbTimestamp(merged.expiresAt), policy.applicationId, isActive, policy.requestsPerMinute,
       JSON.stringify(policy.ipAllowlist), JSON.stringify(policy.allowedModels), JSON.stringify(policy.allowedProviders), id],
    );
    if (!result.affectedRows) throw new Error("Key does not exist or has been revoked.");
  } else {
    if (patch.isActive !== undefined || patch.applicationId !== undefined || patch.requestsPerMinute !== undefined ||
        patch.ipAllowlist !== undefined || patch.allowedModels !== undefined || patch.allowedProviders !== undefined) {
      throw new Error("Key policy options need migration 0003. Run db:migrate first.");
    }
    const result = await execute(
      "UPDATE api_keys SET name=?,permissions=?,requests_per_day=?,tokens_per_month=?,expires_at=? WHERE id=? AND revoked_at IS NULL",
      [merged.name.trim().slice(0, 120), JSON.stringify(merged.permissions), merged.requestsPerDay, merged.tokensPerMonth,
       toDbTimestamp(merged.expiresAt), id],
    );
    if (!result.affectedRows) throw new Error("Key does not exist or has been revoked.");
  }
  await audit("api_key.updated", actor, "api_key", id, {
    name: merged.name, permissions: merged.permissions,
    requestsPerDay: merged.requestsPerDay, tokensPerMonth: merged.tokensPerMonth,
    isActive: patch.isActive, applicationId: policy.applicationId,
    requestsPerMinute: policy.requestsPerMinute, ipAllowlist: policy.ipAllowlist,
    allowedModels: policy.allowedModels,
  });
  return getApiKey(id);
}

export async function setApiKeyActive(id: string, isActive: boolean, actor: string) {
  if (!(await hasSliceASchema())) throw new Error("Activate/deactivate needs migration 0003. Run db:migrate first.");
  const result = await execute(
    "UPDATE api_keys SET is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revoked_at IS NULL",
    [isActive ? 1 : 0, id],
  );
  if (!result.affectedRows) throw new Error("Key does not exist or has been revoked.");
  await audit(isActive ? "api_key.activated" : "api_key.deactivated", actor, "api_key", id);
  return getApiKey(id);
}

/**
 * Rotate in place: same key id, quotas, policy and history; new secret.
 * The old secret stops working immediately.
 */
export async function rotateApiKey(id: string, actor: string) {
  const existing = await getApiKey(id);
  if (!existing) throw new Error("Key does not exist.");
  if (existing.revoked_at) throw new Error("A revoked key cannot be rotated. Create a new key instead.");
  const { secret, prefix } = newPlatformApiKey();
  const extended = await hasSliceASchema();
  const result = extended
    ? await execute(
        "UPDATE api_keys SET key_prefix=?,key_hash=?,rotated_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revoked_at IS NULL",
        [prefix, hashPlatformKey(secret), id],
      )
    : await execute(
        "UPDATE api_keys SET key_prefix=?,key_hash=? WHERE id=? AND revoked_at IS NULL",
        [prefix, hashPlatformKey(secret), id],
      );
  if (!result.affectedRows) throw new Error("Key does not exist or has been revoked.");
  await audit("api_key.rotated", actor, "api_key", id, { prefix });
  return { id, name: String(existing.name), prefix, secret };
}

export async function revokeApiKey(id: string, actor: string) {
  const result = await execute("UPDATE api_keys SET revoked_at=UTC_TIMESTAMP() WHERE id=? AND revoked_at IS NULL", [id]);
  if (!result.affectedRows) throw new Error("Key does not exist or has already been revoked.");
  await audit("api_key.revoked", actor, "api_key", id);
}

/** Per-key request history + aggregates from usage_events. */
export async function apiKeyHistory(id: string, limit = 50) {
  const key = await getApiKey(id);
  if (!key) throw new Error("Key does not exist.");
  const extended = await hasSliceASchema();
  const capped = Math.min(500, Math.max(1, Math.floor(limit)));
  const [totals] = await rows<{
    requests: number; failures: number; prompt_tokens: number; completion_tokens: number;
    cost: string | number; avg_duration_ms: string | number | null; last_request_at: string | null;
  }>(
    `SELECT COUNT(*) AS requests,
            SUM(CASE WHEN success=0 THEN 1 ELSE 0 END) AS failures,
            COALESCE(SUM(prompt_tokens),0) AS prompt_tokens,
            COALESCE(SUM(completion_tokens),0) AS completion_tokens,
            COALESCE(SUM(estimated_cost_usd),0) AS cost,
            ${extended ? "AVG(duration_ms)" : "NULL"} AS avg_duration_ms,
            MAX(created_at) AS last_request_at
       FROM usage_events WHERE api_key_id=?`,
    [id],
  );
  const events = await rows(
    `SELECT request_id,endpoint,provider,model,prompt_tokens,completion_tokens,estimated_cost_usd,
            success,error_code,${extended ? "duration_ms," : "NULL AS duration_ms,"}created_at
       FROM usage_events WHERE api_key_id=? ORDER BY created_at DESC, id DESC LIMIT ${capped}`,
    [id],
  );
  const requests = Number(totals?.requests || 0);
  const failures = Number(totals?.failures || 0);
  return {
    key,
    totals: {
      requests,
      failures,
      errorRate: requests ? Number((failures / requests).toFixed(4)) : 0,
      promptTokens: Number(totals?.prompt_tokens || 0),
      completionTokens: Number(totals?.completion_tokens || 0),
      totalTokens: Number(totals?.prompt_tokens || 0) + Number(totals?.completion_tokens || 0),
      estimatedCostUsd: Number(totals?.cost || 0),
      avgDurationMs: totals?.avg_duration_ms == null ? null : Math.round(Number(totals.avg_duration_ms)),
      lastRequestAt: totals?.last_request_at || null,
    },
    events,
  };
}

// ---------------------------------------------------------------------------
// Applications (external products such as Schemes)
// ---------------------------------------------------------------------------

export function slugifyApplication(name: string): string {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

export type ApplicationInput = {
  name: string;
  slug?: string;
  description?: string;
  homepageUrl?: string;
  status?: "active" | "disabled";
};

function validateApplication(input: ApplicationInput) {
  if (!input.name?.trim() || input.name.trim().length > 160) throw new Error("Application name must be 1-160 characters.");
  const slug = slugifyApplication(input.slug || input.name);
  if (!slug) throw new Error("Application slug must contain letters or numbers.");
  if (input.homepageUrl && !/^https?:\/\//i.test(input.homepageUrl)) throw new Error("Homepage URL must start with http:// or https://.");
  if (input.status && !["active", "disabled"].includes(input.status)) throw new Error("Status must be active or disabled.");
  return slug;
}

async function requireApplicationsSchema() {
  if (!(await hasSliceASchema())) throw new Error("Applications need migration 0003. Run db:migrate first.");
}

export async function listApplications() {
  if (!(await hasSliceASchema())) return [];
  return rows(
    `SELECT applications.*,
            (SELECT COUNT(*) FROM api_keys WHERE api_keys.application_id=applications.id AND api_keys.revoked_at IS NULL) AS active_keys,
            (SELECT COUNT(*) FROM usage_events WHERE usage_events.application_id=applications.id) AS total_requests,
            (SELECT COALESCE(SUM(prompt_tokens+completion_tokens),0) FROM usage_events WHERE usage_events.application_id=applications.id) AS total_tokens
       FROM applications ORDER BY created_at DESC`,
  );
}

export async function createApplication(input: ApplicationInput, actor: string) {
  await requireApplicationsSchema();
  const slug = validateApplication(input);
  const id = randomUUID();
  try {
    await execute(
      "INSERT INTO applications (id,name,slug,description,homepage_url,status,owner_user_id,created_by) VALUES (?,?,?,?,?,?,?,?)",
      [id, input.name.trim(), slug, (input.description || "").slice(0, 1000), (input.homepageUrl || "").slice(0, 500),
       input.status || "active", actor, actor],
    );
  } catch (error) {
    if (String((error as { code?: unknown })?.code) === "23505") throw new Error(`An application with slug "${slug}" already exists.`);
    throw error;
  }
  await audit("application.created", actor, "application", id, { name: input.name.trim(), slug });
  return (await rows("SELECT * FROM applications WHERE id=? LIMIT 1", [id]))[0];
}

export async function updateApplication(id: string, patch: Partial<ApplicationInput>, actor: string) {
  await requireApplicationsSchema();
  const existing = (await rows<Record<string, unknown>>("SELECT * FROM applications WHERE id=? LIMIT 1", [id]))[0];
  if (!existing) throw new Error("Application does not exist.");
  const merged: ApplicationInput = {
    name: patch.name ?? String(existing.name),
    slug: patch.slug ?? String(existing.slug),
    description: patch.description ?? String(existing.description || ""),
    homepageUrl: patch.homepageUrl ?? String(existing.homepage_url || ""),
    status: patch.status ?? (existing.status as "active" | "disabled"),
  };
  const slug = validateApplication(merged);
  try {
    await execute(
      "UPDATE applications SET name=?,slug=?,description=?,homepage_url=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [merged.name.trim(), slug, (merged.description || "").slice(0, 1000), (merged.homepageUrl || "").slice(0, 500), merged.status, id],
    );
  } catch (error) {
    if (String((error as { code?: unknown })?.code) === "23505") throw new Error(`An application with slug "${slug}" already exists.`);
    throw error;
  }
  await audit("application.updated", actor, "application", id, { name: merged.name, slug, status: merged.status });
  return (await rows("SELECT * FROM applications WHERE id=? LIMIT 1", [id]))[0];
}

export async function deleteApplication(id: string, actor: string) {
  await requireApplicationsSchema();
  // Keys/subscriptions keep working: their application_id is SET NULL by FK.
  const result = await execute("DELETE FROM applications WHERE id=?", [id]);
  if (!result.affectedRows) throw new Error("Application does not exist.");
  await audit("application.deleted", actor, "application", id);
}
