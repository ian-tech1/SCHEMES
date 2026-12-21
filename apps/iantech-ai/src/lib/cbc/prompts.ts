import type { DocumentTypeDefinition } from "./document-types";
import type { GenerationInput, ResolvedCbcContext } from "./schema";

const DETAIL_GUIDANCE: Record<ResolvedCbcContext["detailLevel"], string> = {
  brief: "Keep it concise: short sections, only essential table rows, no padding.",
  standard: "Standard depth: complete, classroom-ready detail without repetition.",
  detailed: "Detailed: thorough explanations, examples, differentiation and assessment detail in every section.",
};

export function buildSystemPrompt(definition: DocumentTypeDefinition, context: ResolvedCbcContext): string {
  const curriculumRule = context.curriculumReferenceProvided
    ? "The teacher supplied curriculum reference text in the request. Ground strands, sub-strands and learning outcomes ONLY in that supplied text (and any retrieved sources). Quote/paraphrase it faithfully; do not add curriculum codes, outcome wordings or references that are not in the supplied text."
    : "No curriculum reference data was supplied and you do not have verified access to the current official curriculum design. Do NOT invent official curriculum references: no fabricated strand/sub-strand names presented as official, no curriculum codes, no quoted official outcomes, no claims of approval. Where a learning outcome or curriculum element is needed, draft it from the teacher's topic and append '(teacher to confirm)' so the teacher verifies it against the current official curriculum design.";
  return [
    `You are an expert ${context.country} ${context.curriculum} education document writer producing a ${definition.label}.`,
    definition.guidance,
    curriculumRule,
    DETAIL_GUIDANCE[context.detailLevel],
    `Write in ${context.language}. Use placeholders such as [Learner Name], [Date], [Score] for facts that were not supplied; never fabricate learner names, scores, school results, dates or official approvals.`,
    `Required sections, in this order, using these exact headings: ${definition.requiredSections.join("; ")}. You may add these optional sections where useful: ${(definition.optionalSections ?? []).join("; ") || "none"}.`,
    definition.tableColumns
      ? `The main table must use exactly these column headers as its first row: ${definition.tableColumns.join(" | ")}. Put tabular data in the section's "rows" array (first row = headers), not as pipe-separated text in content.`
      : "Put any tabular data in the section's \"rows\" array (first row = headers), not as pipe-separated text in content.",
    definition.marksBearing
      ? "Marks discipline: write every question's/criterion's marks explicitly — '(5 marks)' after each question, or a numeric Marks column in tables — and ensure they sum EXACTLY to the requested total marks."
      : "",
    definition.lessonBearing && definition.id !== "lesson-plan"
      ? "Lesson discipline: produce exactly the requested number of lessons (weeks × lessons per week when given), one table row per lesson."
      : "",
    definition.id === "lesson-plan"
      ? "Timing discipline: lesson stage minutes in the Lesson Development table must sum EXACTLY to the requested lesson duration."
      : "",
    "Return exactly one JSON object with fields: title (string), documentType (string), summary (string), sections (array of {heading:string, content:string, rows?:array of arrays of strings}), sources (array of {title:string, reference:string}), reviewNotes (array of strings), disclaimer (string). No markdown fences, no commentary outside the JSON.",
    "Any cited source reference must exactly match a supplied source label; do not fabricate citations. If no sources were supplied, return an empty sources array.",
    "In reviewNotes, list everything the teacher must verify or complete before use.",
  ].filter(Boolean).join("\n\n");
}

export function buildUserPrompt(
  input: GenerationInput,
  definition: DocumentTypeDefinition,
  context: ResolvedCbcContext,
): string {
  const line = (label: string, value: string | number | null) =>
    `${label}: ${value === null || value === "" ? "not specified" : value}`;
  const lines = [
    line("Document type", `${definition.id} (${definition.label})`),
    line("Title", input.title || "generate a concise, specific title"),
    line("Country", context.country),
    line("Curriculum", context.curriculum),
    line("Grade", context.grade),
    line("Learning area", context.learningArea),
    line("Strand (teacher-supplied)", context.strand),
    line("Sub-strand (teacher-supplied)", context.substrand),
    line("Topic", context.topic),
    line("Term", context.term),
    line("Year", context.year),
    line("Weeks", context.weeks),
    line("Lessons per week", context.lessonsPerWeek),
    line("Total lessons", context.lessons),
    line("Lesson / paper duration (minutes)", context.durationMinutes),
    line("Question count", context.questionCount),
    line("Total marks", context.totalMarks),
    line("Class size / learner count", context.classSize),
    line("Class / stream", context.className),
    line("School", context.schoolName),
    line("Teacher", context.teacherName),
    line("Audience", context.audience),
    line("Language", context.language),
    line("Detail level", context.detailLevel),
    line("Additional instructions", input.instructions || ""),
  ];
  if (input.curriculumReference?.trim()) {
    lines.push(
      "",
      "TEACHER-SUPPLIED CURRICULUM REFERENCE — ground curriculum content only in this text; do not add references beyond it:",
      input.curriculumReference.trim(),
    );
  } else {
    lines.push("", "No curriculum reference supplied: mark drafted outcomes '(teacher to confirm)' and do not invent official references.");
  }
  return lines.join("\n");
}

export function buildSectionRegenerationPrompt(input: {
  definition: DocumentTypeDefinition;
  context: ResolvedCbcContext;
  documentTitle: string;
  sectionHeading: string;
  currentContent: string;
  instruction: string;
}): { system: string; user: string } {
  return {
    system: [
      `You are revising one section of a ${input.context.country} ${input.context.curriculum} ${input.definition.label}.`,
      "Do not invent official curriculum references, codes or approvals; mark unverified outcomes '(teacher to confirm)'. Use placeholders for unsupplied facts.",
      input.definition.marksBearing ? "Keep marks explicit ('(5 marks)' or a numeric Marks column) and consistent with the document total." : "",
      'Return exactly one JSON object: {heading:string, content:string, rows?:array of arrays of strings}. No markdown fences.',
    ].filter(Boolean).join("\n\n"),
    user: [
      `Document title: ${input.documentTitle}`,
      `Grade: ${input.context.grade || "not specified"}; Learning area: ${input.context.learningArea || "not specified"}; Topic: ${input.context.topic || "not specified"}; Language: ${input.context.language}`,
      `Section to regenerate: ${input.sectionHeading}`,
      `Current section content:\n${input.currentContent.slice(0, 8000) || "(empty)"}`,
      `Teacher instruction: ${input.instruction}`,
    ].join("\n\n"),
  };
}
