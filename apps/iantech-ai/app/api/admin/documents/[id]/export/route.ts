import { NextRequest } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { getDocument } from "@/lib/cbc/documents";
import { exportResponse } from "@/lib/cbc/document-ops";
import { EXPORT_FORMATS, isExportFormat } from "@/lib/export/types";

export const runtime = "nodejs";

/** Session-authed download buttons in the editor/library (no API key needed). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  const format = (request.nextUrl.searchParams.get("format") || "docx").toLowerCase();
  if (!isExportFormat(format)) {
    return jsonError(`Format must be one of: ${EXPORT_FORMATS.join(", ")}.`, 400, "invalid_request");
  }
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const record = await getDocument(id, user.userId).catch(() => null);
  if (!record) return jsonError("Document not found.", 404, "not_found");
  try {
    return await exportResponse({ record, format, ownerId: user.userId, source: "session" });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Document export failed.", 500, "export_failed");
  }
}
