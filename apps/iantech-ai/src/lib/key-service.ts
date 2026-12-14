import { randomUUID } from "node:crypto";
import { rows, execute } from "@/lib/db";
import { hashPlatformKey, newPlatformApiKey } from "@/lib/crypto";
import { audit } from "@/lib/audit";

export type ApiPermission = "chat:completions" | "generate:documents" | "models:read" | "usage:read" | "knowledge:search" | "embeddings:create" | "images:generate";
const ALLOWED: ApiPermission[] = ["chat:completions", "generate:documents", "models:read", "usage:read", "knowledge:search", "embeddings:create", "images:generate"];

export async function createApiKey(input: {
  name: string; permissions: ApiPermission[]; requestsPerDay: number; tokensPerMonth: number; expiresAt?: string; actor: string;
}) {
  if (!input.name.trim()) throw new Error("Name this API key.");
  if (!input.permissions.length || input.permissions.some((permission) => !ALLOWED.includes(permission))) throw new Error("Select one or more supported permissions.");
  if (!Number.isInteger(input.requestsPerDay) || input.requestsPerDay < 1 || input.requestsPerDay > 100_000) throw new Error("Daily request limit must be between 1 and 100,000.");
  if (!Number.isInteger(input.tokensPerMonth) || input.tokensPerMonth < 1 || input.tokensPerMonth > 1_000_000_000) throw new Error("Monthly token limit is outside the allowed range.");
  if (input.expiresAt && (!Number.isFinite(Date.parse(input.expiresAt)) || Date.parse(input.expiresAt) <= Date.now())) throw new Error("Expiry must be a valid future date and time.");
  const expiresAt = input.expiresAt ? new Date(input.expiresAt).toISOString().slice(0, 19).replace("T", " ") : null;
  const { secret, prefix } = newPlatformApiKey();
  const id = randomUUID();
  const hash = hashPlatformKey(secret);
  await execute(
    "INSERT INTO api_keys (id,key_prefix,key_hash,name,permissions,requests_per_day,tokens_per_month,expires_at,created_by) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, prefix, hash, input.name.trim().slice(0, 120), JSON.stringify(input.permissions), input.requestsPerDay, input.tokensPerMonth, expiresAt, input.actor],
  );
  await audit("api_key.created", input.actor, "api_key", id, { name: input.name.trim(), permissions: input.permissions, prefix });
  return { id, name: input.name.trim(), prefix, secret, permissions: input.permissions, requestsPerDay: input.requestsPerDay, tokensPerMonth: input.tokensPerMonth, expiresAt };
}

export async function listApiKeys() {
  return rows("SELECT id,key_prefix,name,permissions,requests_per_day,tokens_per_month,expires_at,revoked_at,last_used_at,created_at FROM api_keys ORDER BY created_at DESC");
}

export async function revokeApiKey(id: string, actor: string) {
  const result = await execute("UPDATE api_keys SET revoked_at=UTC_TIMESTAMP() WHERE id=? AND revoked_at IS NULL", [id]);
  if (!result.affectedRows) throw new Error("Key does not exist or has already been revoked.");
  await audit("api_key.revoked", actor, "api_key", id);
}
