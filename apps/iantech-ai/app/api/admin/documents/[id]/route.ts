import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { deleteDocument, getDocument, listVersions, updateDocumentContent } from "@/lib/cbc/documents";
import { EditDocumentSchema, applyEdit, documentResponse } from "@/lib/cbc/document-ops";

export const runtime = "nodejs";

async function authed(request: NextRequest, id: string) {
  if (!z.string().uuid().safeParse(id).success) return { error: jsonError("Invalid document ID.", 400, "invalid_request") };
  const user = await requireAdmin(request);
  if (isResponse(user)) return { error: user };
  return { user };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await authed(request, id);
  if (error || !user) return error;
  const record = await getDocument(id, user.userId).catch(() => null);
  if (!record) return jsonError("Document not found.", 404, "not_found");
  const versions = await listVersions(id, user.userId);
  return NextResponse.json(
    { ...documentResponse(record), versions },
    { headers: { "cache-control": "no-store" } },
  );
}

/** Editor save: edit sections/title/folder/tags; snapshots a new version. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await authed(request, id);
  if (error || !user) return error;
  let edit: z.infer<typeof EditDocumentSchema>;
  try {
    edit = EditDocumentSchema.parse(await request.json());
  } catch (err) {
    return jsonError(err instanceof Error ? err.message.slice(0, 500) : "Invalid edit.", 400, "invalid_request");
  }
  const record = await getDocument(id, user.userId).catch(() => null);
  if (!record) return jsonError("Document not found.", 404, "not_found");
  const { title, document } = applyEdit(record, edit);
  const version = await updateDocumentContent({
    id, ownerId: user.userId, title, document,
    folder: edit.folder, tags: edit.tags,
    changeNote: edit.changeNote || "Edited in document editor",
  });
  if (version === null) return jsonError("Document not found.", 404, "not_found");
  await audit("document.updated", user.userId, "document", id, { version });
  const updated = await getDocument(id, user.userId);
  return NextResponse.json({ ...(updated ? documentResponse(updated) : { id, title }), version });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await authed(request, id);
  if (error || !user) return error;
  const deleted = await deleteDocument(id, user.userId).catch(() => false);
  if (!deleted) return jsonError("Document not found.", 404, "not_found");
  await audit("document.deleted", user.userId, "document", id);
  return NextResponse.json({ ok: true, id });
}
