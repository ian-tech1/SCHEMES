import { NextRequest } from "next/server";
import { z } from "zod";
import { recordUsage } from "@/lib/api-auth";
import { jsonError } from "@/lib/http";
import { getDocument } from "@/lib/cbc/documents";
import { exportResponse } from "@/lib/cbc/document-ops";
import { EDUCATION_SCOPES, authenticateAnyScope } from "@/lib/cbc/scope";
import { EXPORT_FORMATS, isExportFormat } from "@/lib/export/types";

export const runtime = "nodejs";
const idSchema = z.string().uuid();

/** Export DOCX/PDF/XLSX/PPTX/MD/TXT/CSV; records download history. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  const format = (request.nextUrl.searchParams.get("format") || "docx").toLowerCase();
  if (!isExportFormat(format)) {
    return jsonError(`Format must be one of: ${EXPORT_FORMATS.join(", ")}.`, 400, "invalid_request");
  }
  const key = await authenticateAnyScope(request, EDUCATION_SCOPES);
  if (key instanceof Response) return key;
  const endpoint = "/api/v1/documents/[id]/export";
  try {
    const record = await getDocument(id, key.createdBy);
    if (!record) {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint, success: false, errorCode: "not_found" });
      return jsonError("Document not found.", 404, "not_found", { "x-request-id": key.requestId });
    }
    const response = await exportResponse({
      record, format, ownerId: key.createdBy, apiKeyId: key.id, source: "api",
      headers: { "x-request-id": key.requestId },
    });
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint, success: true });
    return response;
  } catch (error) {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint, success: false, errorCode: "export_failed" }); } catch { /* Preserve failure. */ }
    return jsonError(error instanceof Error ? error.message : "Document export failed.", 500, "export_failed", { "x-request-id": key.requestId });
  }
}
