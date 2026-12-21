import { NextResponse } from "next/server";
import { z } from "zod";
import { documentTypeDefinition } from "./document-types";
import { DEFAULT_DISCLAIMER, DocumentSectionSchema, resolveCbcContext } from "./schema";
import { repairDocument, validateDocument } from "./validate";
import { parseDocumentJson, recordDownload, type DocumentRecord } from "./documents";
import { exportDocument, normalizeExportDocument, type ExportFormat } from "@/lib/export";

/** Shared edit/export logic for the API-key (v1) and session (admin) routes. */

export const EditDocumentSchema = z.object({
  title: z.string().min(1).max(240).optional(),
  summary: z.string().max(4000).optional(),
  sections: z.array(DocumentSectionSchema).min(1).max(60).optional(),
  folder: z.string().max(120).nullable().optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  changeNote: z.string().max(500).optional(),
}).strict();
export type EditDocumentInput = z.infer<typeof EditDocumentSchema>;

export const RegenerateSectionSchema = z.object({
  sectionIndex: z.number().int().min(0).max(59).optional(),
  heading: z.string().max(300).optional(),
  instruction: z.string().min(3).max(2000),
  model: z.string().max(160).optional(),
  providerId: z.number().int().positive().optional(),
  maxTokens: z.number().int().min(500).max(8192).optional(),
}).strict().refine((v) => v.sectionIndex !== undefined || Boolean(v.heading), {
  message: "Provide sectionIndex or heading.",
});

/** Re-validate an edited document against its type definition + stored metadata. */
export function revalidateDocument(document: Record<string, unknown>): Record<string, unknown> {
  const definition = documentTypeDefinition(String(document.documentType || ""));
  if (!definition) return document;
  const metadata = (document.metadata ?? {}) as Record<string, unknown>;
  const context = resolveCbcContext({
    grade: String(metadata.grade || "") || undefined,
    learningArea: String(metadata.learningArea || "") || undefined,
    topic: String(metadata.topic || "") || undefined,
    weeks: typeof metadata.weeks === "number" ? metadata.weeks : undefined,
    lessonsPerWeek: typeof metadata.lessonsPerWeek === "number" ? metadata.lessonsPerWeek : undefined,
    lessons: typeof metadata.lessons === "number" ? metadata.lessons : undefined,
    durationMinutes: typeof metadata.durationMinutes === "number" ? metadata.durationMinutes : undefined,
    questionCount: typeof metadata.questionCount === "number" ? metadata.questionCount : undefined,
    totalMarks: typeof metadata.totalMarks === "number" ? metadata.totalMarks : undefined,
    curriculumReference: metadata.curriculumReference === "teacher-supplied" ? "supplied" : undefined,
  });
  const doc = document as {
    title: string; sections: { heading: string; content: string; rows?: string[][] }[];
    reviewNotes: string[]; disclaimer: string; teacherConfirm?: string[];
  };
  doc.reviewNotes = Array.isArray(doc.reviewNotes) ? doc.reviewNotes : [];
  doc.disclaimer = doc.disclaimer || "";
  const repairs = repairDocument(doc, definition, context, DEFAULT_DISCLAIMER);
  const validation = validateDocument(doc, definition, context);
  validation.repairs = repairs;
  document.validation = validation;
  document.teacherConfirm = doc.reviewNotes.filter((note) =>
    note.toLowerCase().includes("teacher to confirm") || note.toLowerCase().includes("teacher to complete"));
  return document;
}

export function applyEdit(
  record: DocumentRecord,
  edit: EditDocumentInput,
): { title: string; document: Record<string, unknown> } {
  const document = parseDocumentJson(record);
  if (edit.title !== undefined) document.title = edit.title;
  if (edit.summary !== undefined) document.summary = edit.summary;
  if (edit.sections !== undefined) document.sections = edit.sections;
  document.documentType = document.documentType || record.document_type;
  const title = String(document.title || record.title).slice(0, 240);
  document.title = title;
  return { title, document: revalidateDocument(document) };
}

export function documentResponse(record: DocumentRecord) {
  const document = parseDocumentJson(record);
  return {
    id: record.id,
    object: "document",
    title: record.title,
    documentType: record.document_type,
    provider: record.provider,
    model: record.model,
    version: Number(record.version ?? 1),
    folder: record.folder ?? null,
    tags: Array.isArray(record.tags) ? record.tags : [],
    parentDocumentId: record.parent_document_id ?? null,
    createdAt: record.created_at,
    updatedAt: record.updated_at ?? record.created_at,
    summary: document.summary ?? "",
    sections: document.sections ?? [],
    sources: document.sources ?? [],
    reviewNotes: document.reviewNotes ?? [],
    teacherConfirm: document.teacherConfirm ?? [],
    disclaimer: document.disclaimer ?? "",
    metadata: document.metadata ?? {},
    validation: document.validation ?? null,
  };
}

export async function exportResponse(input: {
  record: DocumentRecord;
  format: ExportFormat;
  ownerId: string;
  apiKeyId?: string | null;
  source: "api" | "session";
  headers?: Record<string, string>;
}): Promise<NextResponse> {
  const doc = normalizeExportDocument(parseDocumentJson(input.record), {
    title: input.record.title,
    documentType: input.record.document_type,
  });
  const { data, contentType, fileName } = await exportDocument(doc, input.format);
  await recordDownload({
    documentId: input.record.id,
    title: input.record.title,
    format: input.format,
    ownerId: input.ownerId,
    apiKeyId: input.apiKeyId ?? null,
    source: input.source,
  }).catch(() => { /* Download history is best-effort. */ });
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "content-type": contentType,
      "content-disposition": `attachment; filename="${fileName}"`,
      "cache-control": "no-store",
      ...(input.headers ?? {}),
    },
  });
}
