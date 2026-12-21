import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, estimateTokenReservation, recordUsage } from "@/lib/api-auth";
import { callProviderJson } from "@/lib/provider";
import { errorToOpenAiResponse, newRequestId, parseOpenAiJson, withRequestId } from "@/lib/openai-compat";

export const runtime = "nodejs";
export const maxDuration = 120;

const schema = z.looseObject({
  model: z.string().max(200).optional(),
  prompt: z.string().min(1).max(32_000),
  n: z.number().int().min(1).max(10).optional(),
  size: z.string().max(32).optional(),
  quality: z.string().max(32).optional(),
  response_format: z.enum(["url", "b64_json"]).optional(),
  style: z.string().max(32).optional(),
  background: z.enum(["transparent", "opaque", "auto"]).optional(),
  output_format: z.enum(["png", "jpeg", "webp"]).optional(),
  output_compression: z.number().int().min(0).max(100).optional(),
  moderation: z.enum(["low", "auto"]).optional(),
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
  const key = await authenticateApiKey(request, "images:generate", estimateTokenReservation(body.prompt, 0), { model: body.model });
  if (key instanceof Response) return withRequestId(key, newRequestId());
  const headers: Record<string, string> = { "x-request-id": key.requestId };
  try {
    const result = await callProviderJson({
      endpoint: "images/generations",
      providerId: body.provider_id,
      model: body.model,
      routing: body.routing,
      body: {
        prompt: body.prompt,
        ...(body.n ? { n: body.n } : {}),
        ...(body.size ? { size: body.size } : {}),
        ...(body.quality ? { quality: body.quality } : {}),
        ...(body.response_format ? { response_format: body.response_format } : {}),
        ...(body.style ? { style: body.style } : {}),
        ...(body.background ? { background: body.background } : {}),
        ...(body.output_format ? { output_format: body.output_format } : {}),
        ...(body.output_compression !== undefined ? { output_compression: body.output_compression } : {}),
        ...(body.moderation ? { moderation: body.moderation } : {}),
        ...(body.user ? { user: body.user } : {}),
      },
    });
    await recordUsage({
      requestId: key.requestId, keyId: key.id, userId: key.createdBy, provider: result.provider, model: result.model,
      endpoint: "/api/v1/images/generations",
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens || (body.n || 1) * (body.quality === "hd" || body.quality === "high" ? 2000 : 1000),
      estimatedCostUsd: result.costUsd || 0,
      success: true,
    });
    if (result.warnings.length) headers["x-itai-ignored-params"] = result.warnings.join(",");
    return NextResponse.json(result.body, { headers: { "cache-control": "no-store", "x-provider": result.provider, "x-model": result.model, ...headers } });
  } catch (error) {
    try {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/images/generations", success: false, errorCode: (error as { code?: string })?.code || "provider_error" });
    } catch { /* Preserve provider error. */ }
    return errorToOpenAiResponse(error, 502, headers);
  }
}
