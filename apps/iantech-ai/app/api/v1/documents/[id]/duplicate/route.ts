import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordUsage } from "@/lib/api-auth";
import { jsonError } from "@/lib/http";
import { duplicateDocument, getDocument } from "@/lib/cbc/documents";
import { documentResponse } from "@/lib/cbc/document-ops";
import { EDUCATION_SCOPES, authenticateAnyScope } from "@/lib/cbc/scope";

export const runtime = "nodejs";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  const key = await authenticateAnyScope(request, EDUCATION_SCOPES);
  if (key instanceof Response) return key;
  try {
    const copyId = await duplicateDocument(id, key.createdBy);
    if (!copyId) return jsonError("Document not found.", 404, "not_found", { "x-request-id": key.requestId });
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]/duplicate", success: true });
    const copy = await getDocument(copyId, key.createdBy);
    return NextResponse.json(
      copy ? documentResponse(copy) : { id: copyId },
      { status: 201, headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
    );
  } catch {
    return jsonError("Document could not be duplicated.", 503, "service_unavailable");
  }
}
