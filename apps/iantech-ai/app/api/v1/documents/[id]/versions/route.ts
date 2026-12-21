import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordUsage } from "@/lib/api-auth";
import { jsonError } from "@/lib/http";
import { getDocument, getVersion, listVersions, updateDocumentContent } from "@/lib/cbc/documents";
import { documentResponse, revalidateDocument } from "@/lib/cbc/document-ops";
import { EDUCATION_SCOPES, authenticateAnyScope } from "@/lib/cbc/scope";

export const runtime = "nodejs";

async function authed(request: NextRequest, id: string) {
  if (!z.string().uuid().safeParse(id).success) return { error: jsonError("Invalid document ID.", 400, "invalid_request") };
  const key = await authenticateAnyScope(request, EDUCATION_SCOPES);
  if (key instanceof Response) return { error: key };
  return { key };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { key, error } = await authed(request, id);
  if (error || !key) return error;
  const record = await getDocument(id, key.createdBy).catch(() => null);
  if (!record) return jsonError("Document not found.", 404, "not_found", { "x-request-id": key.requestId });
  const data = await listVersions(id, key.createdBy);
  await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]/versions", success: true });
  return NextResponse.json({ object: "list", data }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
}

/** Restore a previous version as a new version (history is never rewritten). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { key, error } = await authed(request, id);
  if (error || !key) return error;
  let version: number;
  try {
    version = z.object({ version: z.number().int().positive() }).strict().parse(await request.json()).version;
  } catch {
    return jsonError("Provide { version: <number> } to restore.", 400, "invalid_request");
  }
  const snapshot = await getVersion(id, version, key.createdBy);
  if (!snapshot) return jsonError("Version not found (versioning requires migration 0005).", 404, "not_found");
  const document = revalidateDocument(
    typeof snapshot.document_json === "string" ? JSON.parse(snapshot.document_json) : snapshot.document_json,
  );
  const newVersion = await updateDocumentContent({
    id, ownerId: key.createdBy, title: snapshot.title, document,
    changeNote: `Restored version ${version}`,
  });
  if (newVersion === null) return jsonError("Document not found.", 404, "not_found");
  await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/documents/[id]/versions", success: true });
  const updated = await getDocument(id, key.createdBy);
  return NextResponse.json(
    { ...(updated ? documentResponse(updated) : { id }), version: newVersion, restoredFrom: version },
    { headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
  );
}
