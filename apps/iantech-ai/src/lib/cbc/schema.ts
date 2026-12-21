import { z } from "zod";
import { ALL_DOCUMENT_TYPE_IDS } from "./document-types";

/**
 * CBC generation input + structured document shape (slice C).
 * Backward compatible with the pre-slice-C input: every old field keeps its
 * name and meaning; new CBC fields are all optional.
 */
export const CbcContextSchema = z.object({
  country: z.string().max(80).optional(),
  curriculum: z.string().max(80).optional(),
  grade: z.string().max(64).optional(),
  /** Learning area (CBC term). `subject` is the legacy alias. */
  learningArea: z.string().max(120).optional(),
  subject: z.string().max(120).optional(),
  strand: z.string().max(200).optional(),
  substrand: z.string().max(240).optional(),
  topic: z.string().max(240).optional(),
  term: z.string().max(64).optional(),
  year: z.number().int().min(2000).max(2100).optional(),
  weeks: z.number().int().min(1).max(20).optional(),
  lessonsPerWeek: z.number().int().min(1).max(10).optional(),
  /** Total lessons, when the caller knows it directly (Schemes integration). */
  lessons: z.number().int().min(1).max(200).optional(),
  durationMinutes: z.number().int().min(5).max(600).optional(),
  questionCount: z.number().int().min(1).max(100).optional(),
  /** Total marks. `totalMarks` is accepted as an alias of legacy `marks`. */
  marks: z.number().int().min(1).max(500).optional(),
  totalMarks: z.number().int().min(1).max(500).optional(),
  classSize: z.number().int().min(1).max(200).optional(),
  className: z.string().max(80).optional(),
  schoolName: z.string().max(160).optional(),
  teacherName: z.string().max(120).optional(),
  audience: z.string().max(160).optional(),
  language: z.string().max(80).optional(),
  detailLevel: z.enum(["brief", "standard", "detailed"]).optional(),
  /**
   * Curriculum reference text supplied BY THE TEACHER / calling system
   * (e.g. pasted outcomes from their curriculum design). When absent, the
   * engine must not invent official references and marks outcomes
   * teacher-to-confirm.
   */
  curriculumReference: z.string().max(12000).optional(),
  instructions: z.string().max(6000).optional(),
});
export type CbcContext = z.infer<typeof CbcContextSchema>;

export const GenerationInputSchema = CbcContextSchema.extend({
  type: z.enum(ALL_DOCUMENT_TYPE_IDS),
  title: z.string().min(3).max(240).optional(),
  profileId: z.string().uuid().optional(),
  collectionIds: z.array(z.string().uuid()).max(10).optional(),
  model: z.string().max(160).optional(),
  providerId: z.number().int().positive().optional(),
  maxTokens: z.number().int().min(500).max(8192).optional(),
  /** Set false to skip the one automatic structural-repair AI pass. */
  repair: z.boolean().optional(),
  /** Optional library folder to file the generated document under. */
  folder: z.string().max(120).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
}).strict();
export type GenerationInput = z.infer<typeof GenerationInputSchema>;

/** Normalised view of the CBC context with defaults + aliases resolved. */
export type ResolvedCbcContext = {
  country: string;
  curriculum: string;
  grade: string;
  learningArea: string;
  strand: string;
  substrand: string;
  topic: string;
  term: string;
  year: number | null;
  weeks: number | null;
  lessonsPerWeek: number | null;
  lessons: number | null;
  durationMinutes: number | null;
  questionCount: number | null;
  totalMarks: number | null;
  classSize: number | null;
  className: string;
  schoolName: string;
  teacherName: string;
  audience: string;
  language: string;
  detailLevel: "brief" | "standard" | "detailed";
  curriculumReferenceProvided: boolean;
};

export function resolveCbcContext(input: CbcContext & { language?: string }, profileLanguage?: string): ResolvedCbcContext {
  const weeks = input.weeks ?? null;
  const lessonsPerWeek = input.lessonsPerWeek ?? null;
  const lessons = input.lessons ?? (weeks && lessonsPerWeek ? weeks * lessonsPerWeek : null);
  return {
    country: input.country?.trim() || "Kenya",
    curriculum: input.curriculum?.trim() || "CBC (Competency Based Curriculum)",
    grade: input.grade?.trim() || "",
    learningArea: (input.learningArea || input.subject || "").trim(),
    strand: input.strand?.trim() || "",
    substrand: input.substrand?.trim() || "",
    topic: input.topic?.trim() || "",
    term: input.term?.trim() || "",
    year: input.year ?? null,
    weeks,
    lessonsPerWeek,
    lessons,
    durationMinutes: input.durationMinutes ?? null,
    questionCount: input.questionCount ?? null,
    totalMarks: input.totalMarks ?? input.marks ?? null,
    classSize: input.classSize ?? null,
    className: input.className?.trim() || "",
    schoolName: input.schoolName?.trim() || "",
    teacherName: input.teacherName?.trim() || "",
    audience: input.audience?.trim() || "",
    language: input.language?.trim() || profileLanguage?.trim() || "English",
    detailLevel: input.detailLevel ?? "standard",
    curriculumReferenceProvided: Boolean(input.curriculumReference?.trim()),
  };
}

const cell = z
  .union([z.string(), z.number(), z.boolean(), z.null()])
  .transform((value) => (value === null ? "" : String(value)));

export const DocumentSectionSchema = z.object({
  heading: z.string().min(1).max(300),
  content: z.string().max(60000).default(""),
  rows: z.array(z.array(cell).max(20)).max(300).optional(),
});
export type DocumentSection = z.infer<typeof DocumentSectionSchema>;

export const StructuredDocumentSchema = z.object({
  title: z.string().min(1).transform((v) => v.slice(0, 240)),
  documentType: z.string().optional(),
  summary: z.string().max(4000).default(""),
  sections: z.array(DocumentSectionSchema).min(1).max(60),
  sources: z.array(z.object({ title: z.string(), reference: z.string() })).default([]),
  reviewNotes: z.array(z.string()).default([]),
  disclaimer: z.string().max(2000).default(""),
});
export type StructuredDocument = z.infer<typeof StructuredDocumentSchema> & {
  documentType: string;
  metadata: Record<string, unknown>;
  teacherConfirm: string[];
  validation: import("./validate").ValidationReport;
};

export const TEACHER_CONFIRM_MARKER = "teacher to confirm";

export const DEFAULT_DISCLAIMER =
  "Draft generated with AI assistance. Review, adapt and confirm all curriculum references, outcomes, marks and learner details against your current official curriculum design and school records before use. This document is not an official curriculum or examination publication.";
