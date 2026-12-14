import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { listConfiguredModels } from "@/lib/provider";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  const key = await authenticateApiKey(request, "models:read");
  if (key instanceof Response) return key;
  let finalized = false;
  try {
    const models = await listConfiguredModels();
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/models", success: true }); finalized = true;
    return NextResponse.json({ object: "list", data: models }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    if (!finalized) try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/models", success: false, errorCode: "service_unavailable" }); } catch { /* Preserve service response. */ }
    return jsonError("Model catalog is currently unavailable.", 503, "service_unavailable");
  }
}
