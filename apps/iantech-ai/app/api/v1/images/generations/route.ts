import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, estimateTokenReservation, recordUsage } from "@/lib/api-auth";
import { callProviderJson } from "@/lib/provider";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const schema = z.object({ model: z.string().max(160).optional(), prompt: z.string().min(1).max(20_000), n: z.number().int().min(1).max(4).optional(), size: z.enum(["256x256", "512x512", "1024x1024", "1792x1024", "1024x1792", "1024x1536", "1536x1024", "auto"]).optional(), quality: z.enum(["standard", "hd", "low", "medium", "high", "auto"]).optional(), response_format: z.enum(["url", "b64_json"]).optional(), style: z.enum(["vivid", "natural"]).optional(), background: z.enum(["transparent", "opaque", "auto"]).optional(), output_format: z.enum(["png", "jpeg", "webp"]).optional(), provider_id: z.number().int().positive().optional() }).strict();

export async function POST(request: NextRequest) {
  let body: z.infer<typeof schema>;
  try { body = schema.parse(await request.json()); } catch (error) { return jsonError(error instanceof Error ? error.message : "Invalid image-generation request.", 400, "invalid_request"); }
  const key = await authenticateApiKey(request, "images:generate", estimateTokenReservation(body.prompt, 0));
  if (key instanceof Response) return key;
  try {
    const result = await callProviderJson({ endpoint: "images/generations", providerId: body.provider_id, model: body.model, body: { prompt: body.prompt, ...(body.n ? { n: body.n } : {}), ...(body.size ? { size: body.size } : {}), ...(body.quality ? { quality: body.quality } : {}), ...(body.response_format ? { response_format: body.response_format } : {}), ...(body.style ? { style: body.style } : {}), ...(body.background ? { background: body.background } : {}), ...(body.output_format ? { output_format: body.output_format } : {}) } });
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, provider: result.provider, model: result.model, endpoint: "/api/v1/images/generations", completionTokens: (body.n || 1) * (body.quality === "hd" || body.quality === "high" ? 2000 : 1000), success: true });
    return NextResponse.json(result.body, { headers: { "cache-control": "no-store", "x-provider": result.provider } });
  } catch (error) {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/images/generations", success: false, errorCode: "provider_error" }); } catch { /* preserve provider error */ }
    return jsonError(error instanceof Error ? error.message : "Image provider request failed.", Number((error as { status?: number })?.status) || 502, "provider_error");
  }
}
