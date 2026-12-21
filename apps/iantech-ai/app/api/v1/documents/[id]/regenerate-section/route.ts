import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { estimateTokenReservation, recordUsage } from "@/lib/api-auth";
import { errorStatus, jsonError } from "@/lib/http";
import { estimateCostUsd } from "@/lib/usage";
import { regenerateSection } from "@/lib/generation";
import { getDocument, parseDocumentJson, updateDocumentContent } from "@/lib/cbc/documents";
import { RegenerateSectionSchema, documentResponse, revalidateDocument } from "@/lib/cbc/document-ops";
import { EDUCATION_SCOPES, authenticateAnyScope } from "@/lib/cbc/scope";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Regenerate one section with AI; saves as a new document version. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  let body: z.infer<typeof RegenerateSectionSchema>;
  try {
    body = RegenerateSectionSchema.parse(await request.json());
  } catch (error) {
    return jsonError(error instanceof Error ? error.message.slice(0, 500) : "Invalid request.", 400, "invalid_request");
  }
  const key = await authenticateAnyScope(
    request, EDUCATION_SCOPES, estimateTokenReservation(body, body.maxTokens ?? 2000),
  );
  if (key instanceof Response) return key;
  const endpoint = "/api/v1/documents/[id]/regenerate-section";
  try {
    const record = await getDocument(id, key.createdBy);
    if (!record) return jsonError("Document not found.", 404, "not_found", { "x-request-id": key.requestId });
    const document = parseDocumentJson(record);
    const sections = Array.isArray(document.sections) ? document.sections as { heading: string; content: string; rows?: string[][] }[] : [];
    const index = body.sectionIndex ?? sections.findIndex((s) => s.heading === body.heading);
    if (index < 0 || index >= sections.length) return jsonError("Section not found.", 404, "not_found");
    const result = await regenerateSection({
      type: record.document_type,
      documentTitle: record.title,
      section: sections[index],
      instruction: body.instruction,
      model: body.model,
      providerId: body.providerId,
      maxTokens: body.maxTokens,
    });
    sections[index] = result.section;
    document.sections = sections;
    const version = await updateDocumentContent({
      id, ownerId: key.createdBy, title: record.title,
      document: revalidateDocument(document),
      changeNote: `Regenerated section "${result.section.heading}"`,
    });
    const cost = estimateCostUsd(result.model, result.usage.promptTokens, result.usage.completionTokens);
    await recordUsage({
      requestId: key.requestId, keyId: key.id, userId: key.createdBy, provider: result.provider,
      model: result.model, endpoint, promptTokens: result.usage.promptTokens,
      completionTokens: result.usage.completionTokens, estimatedCostUsd: cost, success: true,
    });
    const updated = await getDocument(id, key.createdBy);
    return NextResponse.json(
      {
        ...(updated ? documentResponse(updated) : { id }),
        version, regeneratedSection: index,
        usage: { ...result.usage, estimatedCostUsd: cost },
      },
      { headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
    );
  } catch (error) {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint, success: false, errorCode: "generation_failed" }); } catch { /* Preserve error. */ }
    return jsonError(error instanceof Error ? error.message : "Section regeneration failed.", errorStatus(error), "generation_failed", { "x-request-id": key.requestId });
  }
}
