import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordUsage } from "@/lib/api-auth";
import { jsonError } from "@/lib/http";
import { deleteDocument, getDocument, listVersions, updateDocumentContent } from "@/lib/cbc/documents";
import { EditDocumentSchema, applyEdit, documentResponse } from "@/lib/cbc/document-ops";
import { EDUCATION_SCOPES, authenticateAnyScope } from "@/lib/cbc/scope";

export const runtime = "nodejs";
const idSchema = z.string().uuid();

async function authed(request: NextRequest, id: string) {
  if (!idSchema.safeParse(id).success) return { error: jsonError("Invalid document ID.", 400, "invalid_request") };
  const key = await authenticateAnyScope(request, EDUCATION_SCOPES);
  if (key instanceof Response) return { error: key };
  return { key };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { key, error } = await authed(request, id);
  if (error || !key) return error;
  try {
    const record = await getDocument(id, key.createdBy);
    if (!record) {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]", success: false, errorCode: "not_found" });
      return jsonError("Document not found.", 404, "not_found", { "x-request-id": key.requestId });
    }
    const versions = await listVersions(id, key.createdBy);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]", success: true });
    return NextResponse.json(
      { ...documentResponse(record), versions },
      { headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
    );
  } catch {
    return jsonError("Document is temporarily unavailable.", 503, "service_unavailable");
  }
}

/** Edit title/summary/sections/folder/tags; snapshots a new version. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { key, error } = await authed(request, id);
  if (error || !key) return error;
  let edit: z.infer<typeof EditDocumentSchema>;
  try {
    edit = EditDocumentSchema.parse(await request.json());
  } catch (err) {
    return jsonError(err instanceof Error ? err.message.slice(0, 500) : "Invalid edit.", 400, "invalid_request");
  }
  try {
    const record = await getDocument(id, key.createdBy);
    if (!record) return jsonError("Document not found.", 404, "not_found", { "x-request-id": key.requestId });
    const { title, document } = applyEdit(record, edit);
    const version = await updateDocumentContent({
      id, ownerId: key.createdBy, title, document,
      folder: edit.folder, tags: edit.tags,
      changeNote: edit.changeNote || "Edited via API",
    });
    if (version === null) return jsonError("Document not found.", 404, "not_found");
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]", success: true });
    const updated = await getDocument(id, key.createdBy);
    return NextResponse.json(
      { ...(updated ? documentResponse(updated) : { id, title }), version },
      { headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
    );
  } catch {
    return jsonError("Document could not be updated.", 503, "service_unavailable");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { key, error } = await authed(request, id);
  if (error || !key) return error;
  try {
    const deleted = await deleteDocument(id, key.createdBy);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]", success: deleted, errorCode: deleted ? "" : "not_found" });
    if (!deleted) return jsonError("Document not found.", 404, "not_found", { "x-request-id": key.requestId });
    return NextResponse.json({ ok: true, id }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    return jsonError("Document could not be deleted.", 503, "service_unavailable");
  }
}
