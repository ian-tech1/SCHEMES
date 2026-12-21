import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { createApiKey, listApiKeys } from "@/lib/key-service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

const permission = z.enum([
  "chat:completions", "generate:documents", "models:read", "usage:read",
  "knowledge:search", "embeddings:create", "images:generate",
]);

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  permissions: z.array(permission).min(1),
  requestsPerDay: z.number().int().min(1).max(100000).default(1000),
  tokensPerMonth: z.number().int().min(1).max(1000000000).default(1000000),
  expiresAt: z.string().datetime().optional(),
  applicationId: z.string().uuid().nullable().optional(),
  requestsPerMinute: z.number().int().min(1).max(100000).nullable().optional(),
  ipAllowlist: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  allowedModels: z.array(z.string().trim().min(1).max(160)).max(100).optional(),
  allowedProviders: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
}).strict();

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    return NextResponse.json({ data: await listApiKeys() }, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("API keys are temporarily unavailable.", 503, "service_unavailable");
  }
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const body = schema.parse(await request.json());
    const created = await createApiKey({ ...body, actor: user.userId });
    return NextResponse.json(
      { data: created, warning: "Copy this secret now. It will not be shown again." },
      { status: 201, headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Invalid API key request.", 400, "invalid_request");
  }
}
