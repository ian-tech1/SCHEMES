import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { deleteDocument, insertDocument, listDocuments } from "@/lib/cbc/documents";
import { documentTypeDefinition } from "@/lib/cbc/document-types";
import { DocumentSectionSchema } from "@/lib/cbc/schema";
import { revalidateDocument } from "@/lib/cbc/document-ops";

export const runtime = "nodejs";

/** Session-authed library: search/filter/folders over own documents. */
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const params = request.nextUrl.searchParams;
  try {
    const result = await listDocuments(user.userId, {
      q: params.get("q") || undefined,
      type: params.get("type") || undefined,
      folder: params.has("folder") ? params.get("folder") || "" : undefined,
      tag: params.get("tag") || undefined,
      limit: Number(params.get("limit") || 100) || 100,
      offset: Number(params.get("offset") || 0) || 0,
    });
    return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("Documents are temporarily unavailable.", 503, "service_unavailable");
  }
}

const CreateSchema = z.object({
  title: z.string().min(1).max(240),
  documentType: z.string().min(1).max(64).default("school-document"),
  summary: z.string().max(4000).default(""),
  sections: z.array(DocumentSectionSchema).max(60).optional(),
  folder: z.string().max(120).nullable().optional(),
  tags: z.array(z.string().max(40)).max(20).default([]),
}).strict();

/** Create a blank/manual document in the editor (no AI call). */
export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  let body: z.infer<typeof CreateSchema>;
  try {
    body = CreateSchema.parse(await request.json());
  } catch (error) {
    return jsonError(error instanceof Error ? error.message.slice(0, 500) : "Invalid document.", 400, "invalid_request");
  }
  const definition = documentTypeDefinition(body.documentType);
  if (!definition) return jsonError("Unsupported document type.", 400, "invalid_request");
  const sections = body.sections?.length
    ? body.sections
    : definition.requiredSections.map((heading) => ({ heading, content: "" }));
  const document = revalidateDocument({
    title: body.title,
    documentType: definition.id,
    summary: body.summary,
    sections,
    sources: [],
    reviewNotes: [],
    teacherConfirm: [],
    disclaimer: "",
    metadata: { curriculumReference: "not-supplied-teacher-to-confirm", requestedType: body.documentType },
  });
  try {
    const id = await insertDocument({
      title: body.title, documentType: definition.id, document,
      provider: "manual", model: "manual", ownerId: user.userId,
      folder: body.folder ?? null, tags: body.tags, source: "manual",
    });
    await audit("document.created", user.userId, "document", id, { documentType: definition.id });
    return NextResponse.json({ id, ok: true }, { status: 201 });
  } catch {
    return jsonError("Document could not be created.", 503, "service_unavailable");
  }
}

export async function DELETE(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const id = request.nextUrl.searchParams.get("id") || "";
  if (!z.string().uuid().safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  try {
    const deleted = await deleteDocument(id, user.userId);
    if (!deleted) return jsonError("Document not found.", 404, "not_found");
    await audit("document.deleted", user.userId, "document", id);
    return NextResponse.json({ ok: true });
  } catch {
    return jsonError("Document could not be deleted.", 503, "service_unavailable");
  }
}
