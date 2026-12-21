import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { getConfiguredModel } from "@/lib/provider";
import { newRequestId, openAiErrorResponse, withRequestId } from "@/lib/openai-compat";

export const runtime = "nodejs";

/** GET /v1/models/{id} — catch-all so model IDs containing "/" resolve. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string[] }> }) {
  const key = await authenticateApiKey(request, "models:read");
  if (key instanceof Response) return withRequestId(key, newRequestId());
  const headers = { "x-request-id": key.requestId };
  const { id } = await params;
  const modelId = id.map((segment) => decodeURIComponent(segment)).join("/");
  try {
    const model = await getConfiguredModel(modelId);
    if (!model) {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/models/{id}", success: false, errorCode: "model_not_found" }).catch(() => undefined);
      return openAiErrorResponse(`The model '${modelId}' does not exist or is not enabled on any configured provider.`, 404, "model_not_found", headers);
    }
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/models/{id}", success: true }).catch(() => undefined);
    return NextResponse.json(model, { headers: { "cache-control": "no-store", ...headers } });
  } catch {
    return openAiErrorResponse("Model catalog is currently unavailable.", 503, "service_unavailable", headers);
  }
}
