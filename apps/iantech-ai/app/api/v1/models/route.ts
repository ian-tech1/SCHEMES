import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { listConfiguredModels } from "@/lib/provider";
import { errorToOpenAiResponse, newRequestId, withRequestId } from "@/lib/openai-compat";

export const runtime = "nodejs";

const querySchema = z.object({
  task: z.enum(["chat", "embedding", "image", "document"]).optional(),
  provider_id: z.coerce.number().int().positive().optional(),
});

export async function GET(request: NextRequest) {
  const key = await authenticateApiKey(request, "models:read");
  if (key instanceof Response) return withRequestId(key, newRequestId());
  const headers = { "x-request-id": key.requestId };
  let finalized = false;
  try {
    const query = querySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
    let models = await listConfiguredModels();
    if (query.task) models = models.filter((model) => model.tasks.includes(query.task!));
    if (query.provider_id) models = models.filter((model) => model.provider_id === query.provider_id);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/models", success: true });
    finalized = true;
    return NextResponse.json({ object: "list", data: models }, { headers: { "cache-control": "no-store", ...headers } });
  } catch (error) {
    if (!finalized) {
      try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/models", success: false, errorCode: "service_unavailable" }); } catch { /* Preserve service response. */ }
    }
    if (error instanceof z.ZodError) return errorToOpenAiResponse(Object.assign(new Error("Invalid query parameters."), { status: 400, code: "invalid_request" }), 400, headers);
    return errorToOpenAiResponse(Object.assign(new Error("Model catalog is currently unavailable."), { status: 503, code: "service_unavailable" }), 503, headers);
  }
}
