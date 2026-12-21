import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, estimateTokenReservation, recordUsage } from "@/lib/api-auth";
import { callProviderJson } from "@/lib/provider";
import { errorToOpenAiResponse, newRequestId, parseOpenAiJson, withRequestId } from "@/lib/openai-compat";
import { estimateCostUsd } from "@/lib/usage";

export const runtime = "nodejs";
export const maxDuration = 120;

const schema = z.looseObject({
  model: z.string().max(200).optional(),
  input: z.union([
    z.string().min(1).max(200_000),
    z.array(z.string().min(1).max(50_000)).min(1).max(256),
    z.array(z.number().int()).min(1).max(100_000),
    z.array(z.array(z.number().int()).max(100_000)).min(1).max(256),
  ]),
  encoding_format: z.enum(["float", "base64"]).optional(),
  dimensions: z.number().int().positive().max(8192).optional(),
  user: z.string().max(500).optional(),
  provider_id: z.number().int().positive().optional(),
  routing: z.enum(["priority", "cost", "latency", "balanced"]).optional(),
});

export async function POST(request: NextRequest) {
  let body: z.infer<typeof schema>;
  try {
    body = await parseOpenAiJson(request, schema);
  } catch (error) {
    return errorToOpenAiResponse(error, 400, { "x-request-id": newRequestId() });
  }
  const key = await authenticateApiKey(request, "embeddings:create", estimateTokenReservation(body.input), { model: body.model });
  if (key instanceof Response) return withRequestId(key, newRequestId());
  const headers: Record<string, string> = { "x-request-id": key.requestId };
  try {
    const result = await callProviderJson({
      endpoint: "embeddings",
      providerId: body.provider_id,
      model: body.model,
      routing: body.routing,
      body: {
        input: body.input,
        ...(body.encoding_format ? { encoding_format: body.encoding_format } : {}),
        ...(body.dimensions ? { dimensions: body.dimensions } : {}),
        ...(body.user ? { user: body.user } : {}),
      },
    });
    const cost = result.costUsd ?? estimateCostUsd(result.model, result.promptTokens, 0);
    await recordUsage({
      requestId: key.requestId, keyId: key.id, userId: key.createdBy, provider: result.provider, model: result.model,
      endpoint: "/api/v1/embeddings", promptTokens: result.promptTokens, estimatedCostUsd: cost, success: true,
    });
    if (result.warnings.length) headers["x-itai-ignored-params"] = result.warnings.join(",");
    return NextResponse.json(result.body, { headers: { "cache-control": "no-store", "x-provider": result.provider, "x-model": result.model, ...headers } });
  } catch (error) {
    try {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/embeddings", success: false, errorCode: (error as { code?: string })?.code || "provider_error" });
    } catch { /* Preserve provider error. */ }
    return errorToOpenAiResponse(error, 502, headers);
  }
}
