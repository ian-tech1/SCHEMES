import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { getDocument, getVersion, listVersions, updateDocumentContent } from "@/lib/cbc/documents";
import { documentResponse, revalidateDocument } from "@/lib/cbc/document-ops";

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
  return NextResponse.json(
    { object: "list", data: await listVersions(id, user.userId) },
    { headers: { "cache-control": "no-store" } },
  );
}

/** Restore a previous version as a new version. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await authed(request, id);
  if (error || !user) return error;
  let version: number;
  try {
    version = z.object({ version: z.number().int().positive() }).strict().parse(await request.json()).version;
  } catch {
    return jsonError("Provide { version: <number> } to restore.", 400, "invalid_request");
  }
  const snapshot = await getVersion(id, version, user.userId);
  if (!snapshot) return jsonError("Version not found (versioning requires migration 0005).", 404, "not_found");
  const document = revalidateDocument(
    typeof snapshot.document_json === "string" ? JSON.parse(snapshot.document_json) : snapshot.document_json,
  );
  const newVersion = await updateDocumentContent({
    id, ownerId: user.userId, title: snapshot.title, document,
    changeNote: `Restored version ${version}`,
  });
  if (newVersion === null) return jsonError("Document not found.", 404, "not_found");
  await audit("document.version_restored", user.userId, "document", id, { restoredFrom: version, version: newVersion });
  const updated = await getDocument(id, user.userId);
  return NextResponse.json({ ...(updated ? documentResponse(updated) : { id }), version: newVersion, restoredFrom: version });
}
