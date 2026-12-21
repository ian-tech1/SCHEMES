import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { errorStatus, jsonError } from "@/lib/http";
import { regenerateSection } from "@/lib/generation";
import { getDocument, parseDocumentJson, updateDocumentContent } from "@/lib/cbc/documents";
import { RegenerateSectionSchema, documentResponse, revalidateDocument } from "@/lib/cbc/document-ops";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Editor "regenerate section" (session-authed, no API-key quota). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  let body: z.infer<typeof RegenerateSectionSchema>;
  try {
    body = RegenerateSectionSchema.parse(await request.json());
  } catch (error) {
    return jsonError(error instanceof Error ? error.message.slice(0, 500) : "Invalid request.", 400, "invalid_request");
  }
  try {
    const record = await getDocument(id, user.userId);
    if (!record) return jsonError("Document not found.", 404, "not_found");
    const document = parseDocumentJson(record);
    const sections = Array.isArray(document.sections)
      ? document.sections as { heading: string; content: string; rows?: string[][] }[]
      : [];
    const index = body.sectionIndex ?? sections.findIndex((s) => s.heading === body.heading);
    if (index < 0 || index >= sections.length) return jsonError("Section not found.", 404, "not_found");
    const result = await regenerateSection({
      type: record.document_type, documentTitle: record.title, section: sections[index],
      instruction: body.instruction, model: body.model, providerId: body.providerId, maxTokens: body.maxTokens,
    });
    sections[index] = result.section;
    document.sections = sections;
    const version = await updateDocumentContent({
      id, ownerId: user.userId, title: record.title,
      document: revalidateDocument(document),
      changeNote: `Regenerated section "${result.section.heading}"`,
    });
    await audit("document.section_regenerated", user.userId, "document", id, { section: result.section.heading, version });
    const updated = await getDocument(id, user.userId);
    return NextResponse.json({
      ...(updated ? documentResponse(updated) : { id }),
      version, regeneratedSection: index, usage: result.usage,
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Section regeneration failed.", errorStatus(error), "generation_failed");
  }
}
