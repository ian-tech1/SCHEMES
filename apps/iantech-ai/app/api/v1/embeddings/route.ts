import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, estimateTokenReservation, recordUsage } from "@/lib/api-auth";
import { callProviderJson } from "@/lib/provider";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const schema = z.object({ model: z.string().max(160).optional(), input: z.union([z.string().min(1).max(100_000), z.array(z.string().min(1).max(20_000)).min(1).max(128)]), encoding_format: z.enum(["float", "base64"]).optional(), dimensions: z.number().int().positive().max(8192).optional(), provider_id: z.number().int().positive().optional() }).strict();

export async function POST(request: NextRequest) {
  let body: z.infer<typeof schema>;
  try { body = schema.parse(await request.json()); } catch (error) { return jsonError(error instanceof Error ? error.message : "Invalid embeddings request.", 400, "invalid_request"); }
  const key = await authenticateApiKey(request, "embeddings:create", estimateTokenReservation(body.input));
  if (key instanceof Response) return key;
  try {
    const result = await callProviderJson({ endpoint: "embeddings", providerId: body.provider_id, model: body.model, body: { input: body.input, ...(body.encoding_format ? { encoding_format: body.encoding_format } : {}), ...(body.dimensions ? { dimensions: body.dimensions } : {}) } });
    const usage = (result.body as { usage?: { prompt_tokens?: number; total_tokens?: number } })?.usage;
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, provider: result.provider, model: result.model, endpoint: "/api/v1/embeddings", promptTokens: Number(usage?.prompt_tokens || usage?.total_tokens || 0), success: true });
    return NextResponse.json(result.body, { headers: { "cache-control": "no-store", "x-provider": result.provider } });
  } catch (error) {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/embeddings", success: false, errorCode: "provider_error" }); } catch { /* preserve provider error */ }
    return jsonError(error instanceof Error ? error.message : "Embedding provider request failed.", Number((error as { status?: number })?.status) || 502, "provider_error");
  }
}
