import { NextRequest, NextResponse } from "next/server";
import { recordUsage } from "@/lib/api-auth";
import { jsonError } from "@/lib/http";
import { listDocuments } from "@/lib/cbc/documents";
import { EDUCATION_SCOPES, authenticateAnyScope } from "@/lib/cbc/scope";

export const runtime = "nodejs";

/** Library list with search/filter/folders for the calling key's owner. */
export async function GET(request: NextRequest) {
  const key = await authenticateAnyScope(request, EDUCATION_SCOPES);
  if (key instanceof Response) return key;
  const params = request.nextUrl.searchParams;
  try {
    const { data, folders, limit, offset } = await listDocuments(key.createdBy, {
      q: params.get("q") || undefined,
      type: params.get("type") || undefined,
      folder: params.has("folder") ? params.get("folder") || "" : undefined,
      tag: params.get("tag") || undefined,
      limit: Number(params.get("limit") || 50) || 50,
      offset: Number(params.get("offset") || 0) || 0,
    });
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents", success: true });
    return NextResponse.json(
      { object: "list", data, folders, limit, offset },
      { headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
    );
  } catch {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents", success: false, errorCode: "service_unavailable" }); } catch { /* Preserve error. */ }
    return jsonError("Documents are temporarily unavailable.", 503, "service_unavailable");
  }
}
