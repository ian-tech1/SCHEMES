import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { execute, rows } from "@/lib/db";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const idSchema = z.string().uuid();

/** Retrieve one generated document owned by the calling key's owner. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  const key = await authenticateApiKey(request, "generate:documents");
  if (key instanceof Response) return key;
  try {
    const [record] = await rows<{ title: string; document_type: string; document_json: string | Record<string, unknown>; provider: string; model: string; created_at: string }>(
      "SELECT title,document_type,document_json,provider,model,created_at FROM generated_documents WHERE id=? AND created_by=? LIMIT 1",
      [id, key.createdBy],
    );
    if (!record) {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]", success: false, errorCode: "not_found" });
      return jsonError("Document not found.", 404, "not_found", { "x-request-id": key.requestId });
    }
    const document = typeof record.document_json === "string" ? JSON.parse(record.document_json) : record.document_json;
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]", success: true });
    return NextResponse.json({ id, object: "document", title: record.title, documentType: record.document_type, provider: record.provider, model: record.model, createdAt: record.created_at, ...document }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]", success: false, errorCode: "service_unavailable" }); } catch { /* Preserve error. */ }
    return jsonError("Document is temporarily unavailable.", 503, "service_unavailable");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  const key = await authenticateApiKey(request, "generate:documents");
  if (key instanceof Response) return key;
  try {
    const result = await execute("DELETE FROM generated_documents WHERE id=? AND created_by=?", [id, key.createdBy]);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]", success: Boolean(result.affectedRows), errorCode: result.affectedRows ? "" : "not_found" });
    if (!result.affectedRows) return jsonError("Document not found.", 404, "not_found", { "x-request-id": key.requestId });
    return NextResponse.json({ ok: true, id }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    return jsonError("Document could not be deleted.", 503, "service_unavailable");
  }
}
