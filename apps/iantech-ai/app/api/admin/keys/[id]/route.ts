import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { getApiKey, revokeApiKey, setApiKeyActive, updateApiKey } from "@/lib/key-service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const paramsSchema = z.object({ id: z.string().uuid() });

const patchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  permissions: z.array(z.enum([
    "chat:completions", "generate:documents", "models:read", "usage:read",
    "knowledge:search", "embeddings:create", "images:generate",
  ])).min(1).optional(),
  requestsPerDay: z.number().int().min(1).max(100000).optional(),
  tokensPerMonth: z.number().int().min(1).max(1000000000).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().optional(),
  applicationId: z.string().uuid().nullable().optional(),
  requestsPerMinute: z.number().int().min(1).max(100000).nullable().optional(),
  ipAllowlist: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  allowedModels: z.array(z.string().trim().min(1).max(160)).max(100).optional(),
  allowedProviders: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
}).strict();

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = paramsSchema.parse(await params);
    const key = await getApiKey(id);
    if (!key) return jsonError("Key does not exist.", 404, "not_found");
    return NextResponse.json({ data: key }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Key lookup failed.", 400, "invalid_request");
  }
}

/** Edit name/scopes/limits/expiry/policy, or activate/deactivate via isActive. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = paramsSchema.parse(await params);
    const body = patchSchema.parse(await request.json());
    const keys = Object.keys(body);
    const updated = keys.length === 1 && body.isActive !== undefined
      ? await setApiKeyActive(id, body.isActive, user.userId)
      : await updateApiKey(id, body, user.userId);
    return NextResponse.json({ data: updated }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Key update failed.", 400, "invalid_request");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = paramsSchema.parse(await params);
    await revokeApiKey(id, user.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Key revocation failed.", 400, "invalid_request");
  }
}
