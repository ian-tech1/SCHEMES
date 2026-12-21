import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { rows } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { hasKnowledgeV2, readableCollectionSql } from "@/lib/knowledge/store";

export const runtime = "nodejs";

/**
 * GET /api/v1/knowledge/collections — scope `knowledge:search`.
 * Lists collections the key owner may search (own + shared-with-everyone +
 * shared-with-owner) so integrators can discover collection IDs without
 * dashboard access. Read-only; management stays in the signed-in UI.
 */
export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}

export async function GET(request: NextRequest) {
  const key = await authenticateApiKey(request, "knowledge:search");
  if (key instanceof Response) return key;
  try {
    const v2 = await hasKnowledgeV2();
    const access = v2
      ? readableCollectionSql(key.createdBy)
      : { sql: "c.created_by=?", params: [key.createdBy] };
    const data = await rows(
      `SELECT c.id,c.name,c.description,c.allowed_tasks,c.created_at,
              ${v2 ? "c.visibility" : "'private' AS visibility"},
              (c.created_by=?) AS is_owner,
              COUNT(DISTINCT CASE WHEN d.status='ready' THEN d.id END) AS ready_documents
         FROM knowledge_collections c
         LEFT JOIN knowledge_documents d ON d.collection_id=c.id
        WHERE ${access.sql}
        GROUP BY c.id
        ORDER BY c.created_at DESC
        LIMIT 200`,
      [key.createdBy, ...access.params],
    );
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/knowledge/collections", success: true });
    return NextResponse.json(
      { object: "list", data },
      { headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
    );
  } catch {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/knowledge/collections", success: false, errorCode: "collections_failed" }); } catch { /* Keep the caller-facing error. */ }
    return jsonError("Knowledge collections are temporarily unavailable.", 503, "service_unavailable");
  }
}
