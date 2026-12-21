import type { DocumentTypeDefinition } from "./document-types";
import { TEACHER_CONFIRM_MARKER, type ResolvedCbcContext } from "./schema";

/**
 * Structural validation + deterministic repair for generated documents.
 * Checks what a prompt alone cannot guarantee: required sections present,
 * question/criterion marks summing to the requested total, lesson rows
 * matching weeks × lessons-per-week, lesson-plan stage minutes matching the
 * lesson duration, and curriculum-reference honesty (teacher-to-confirm).
 */

export type ValidationIssue = { code: string; message: string; section?: string };
export type ValidationReport = {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  /** Deterministic repairs already applied to the document. */
  repairs: string[];
  checks: {
    requiredSections: { required: string[]; missing: string[] };
    marks: { expected: number | null; found: number | null; questionCount: number | null };
    lessons: { expected: number | null; found: number | null };
    durationMinutes: { expected: number | null; found: number | null };
    curriculumReference: "teacher-supplied" | "not-supplied-teacher-to-confirm";
  };
};

type Section = { heading: string; content: string; rows?: string[][] };
type DocLike = {
  title: string;
  summary?: string;
  sections: Section[];
  reviewNotes?: string[];
  disclaimer?: string;
};

function norm(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Loose heading match: every significant word of the required heading appears. */
export function headingMatches(required: string, heading: string): boolean {
  const stop = new Set(["and", "of", "the", "to", "a", "in"]);
  const words = norm(required).split(" ").filter((w) => w && !stop.has(w));
  const hay = ` ${norm(heading)} `;
  return words.length > 0 && words.every((w) => hay.includes(` ${w}`) || hay.includes(`${w} `) || norm(heading).includes(w));
}

/** Marks written as "(5 marks)", "[5 mks]", "5 marks" at end of a line, etc. */
export function extractBracketMarks(text: string): number[] {
  const found: number[] = [];
  const re = /[([]\s*(\d+(?:\.\d+)?)\s*(?:marks?|mks?|points?)\s*[)\]]/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) found.push(Number(m[1]));
  return found;
}

/** Numeric Marks column total from table rows (header-aware). */
export function extractTableMarks(sections: Section[]): { total: number; count: number } | null {
  let total = 0;
  let count = 0;
  for (const section of sections) {
    const rows = section.rows;
    if (!rows || rows.length < 2) continue;
    const header = rows[0].map(norm);
    const marksCol = header.findIndex((h) => h === "marks" || h === "mark" || h.endsWith(" marks"));
    if (marksCol < 0) continue;
    for (const row of rows.slice(1)) {
      const raw = String(row[marksCol] ?? "").trim();
      if (/^total/i.test(String(row[0] ?? ""))) continue;
      const value = Number(raw.replace(/[^0-9.]/g, ""));
      if (raw && Number.isFinite(value)) { total += value; count += 1; }
    }
  }
  return count ? { total, count } : null;
}

/** Count lesson rows: table rows in a scheme/record section, else "Lesson N" mentions. */
export function countLessons(sections: Section[], definition: DocumentTypeDefinition): number | null {
  if (definition.id === "scheme-of-work" || definition.id === "teaching-record") {
    let best = 0;
    for (const section of sections) {
      if (!section.rows || section.rows.length < 2) continue;
      const header = section.rows[0].map(norm).join(" ");
      if (header.includes("lesson") || header.includes("week")) {
        const dataRows = section.rows.slice(1).filter((r) => r.some((c) => String(c).trim()));
        best = Math.max(best, dataRows.length);
      }
    }
    if (best) return best;
  }
  const text = sections.map((s) => `${s.heading}\n${s.content}`).join("\n");
  const numbers = new Set<number>();
  const re = /\blesson\s+(\d+)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) numbers.add(Number(m[1]));
  return numbers.size ? Math.max(...numbers) : null;
}

/** Sum stage minutes from a lesson-development table (Time/Duration column). */
export function extractStageMinutes(sections: Section[]): number | null {
  for (const section of sections) {
    const rows = section.rows;
    if (!rows || rows.length < 2) continue;
    const header = rows[0].map(norm);
    const col = header.findIndex((h) => h.includes("time") || h.includes("duration") || h.includes("minutes"));
    if (col < 0) continue;
    let total = 0;
    let count = 0;
    for (const row of rows.slice(1)) {
      const value = Number(String(row[col] ?? "").replace(/[^0-9.]/g, ""));
      if (Number.isFinite(value) && value > 0) { total += value; count += 1; }
    }
    if (count) return total;
  }
  return null;
}

export function validateDocument(
  doc: DocLike,
  definition: DocumentTypeDefinition,
  context: ResolvedCbcContext,
): ValidationReport {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const missing = definition.requiredSections.filter(
    (required) => !doc.sections.some((s) => headingMatches(required, s.heading)),
  );
  for (const section of missing) {
    errors.push({ code: "missing_section", message: `Required section "${section}" is missing.`, section });
  }
  if (!doc.sections.length) errors.push({ code: "no_sections", message: "Document has no sections." });
  for (const section of doc.sections) {
    if (!section.content.trim() && !(section.rows && section.rows.length > 1)) {
      warnings.push({ code: "empty_section", message: `Section "${section.heading}" is empty.`, section: section.heading });
    }
    if (section.rows && section.rows.length > 1) {
      const width = section.rows[0].length;
      if (section.rows.some((r) => r.length !== width)) {
        warnings.push({ code: "ragged_table", message: `Table in "${section.heading}" has rows with differing column counts.`, section: section.heading });
      }
    }
  }

  // Marks arithmetic.
  let marksFound: number | null = null;
  let questionCount: number | null = null;
  if (definition.marksBearing) {
    const table = extractTableMarks(doc.sections);
    const bracket = doc.sections.flatMap((s) => extractBracketMarks(`${s.content}\n${(s.rows ?? []).flat().join("\n")}`));
    // Prefer the table Marks column for marking schemes/rubrics; bracket marks
    // for question papers. If both exist they should agree — report the
    // question-paper figure and warn on disagreement.
    if (bracket.length) { marksFound = bracket.reduce((a, b) => a + b, 0); questionCount = bracket.length; }
    else if (table) { marksFound = table.total; questionCount = table.count; }
    if (table && bracket.length && Math.abs(table.total - marksFound!) > 0.001) {
      warnings.push({ code: "marks_disagreement", message: `Table marks total (${table.total}) differs from question marks total (${marksFound}).` });
    }
    if (context.totalMarks !== null) {
      if (marksFound === null) {
        errors.push({ code: "marks_not_found", message: `No per-question marks found; expected a total of ${context.totalMarks} marks.` });
      } else if (Math.abs(marksFound - context.totalMarks) > 0.001) {
        errors.push({ code: "marks_total_mismatch", message: `Question marks sum to ${marksFound}, but ${context.totalMarks} were requested.` });
      }
    }
    if (context.questionCount !== null && questionCount !== null && questionCount !== context.questionCount) {
      warnings.push({ code: "question_count_mismatch", message: `Found ${questionCount} marked questions; ${context.questionCount} were requested.` });
    }
  }

  // Lesson-count arithmetic.
  let lessonsFound: number | null = null;
  if (definition.lessonBearing && definition.id !== "lesson-plan") {
    lessonsFound = countLessons(doc.sections, definition);
    if (context.lessons !== null) {
      if (lessonsFound === null) {
        warnings.push({ code: "lessons_not_countable", message: `Could not count lessons; expected ${context.lessons}.` });
      } else if (lessonsFound !== context.lessons) {
        errors.push({ code: "lesson_count_mismatch", message: `Found ${lessonsFound} lessons, but ${context.lessons} were requested${context.weeks && context.lessonsPerWeek ? ` (${context.weeks} weeks × ${context.lessonsPerWeek} lessons/week)` : ""}.` });
      }
    }
  }

  // Lesson-plan duration arithmetic.
  let durationFound: number | null = null;
  if (definition.id === "lesson-plan") {
    durationFound = extractStageMinutes(doc.sections);
    if (context.durationMinutes !== null) {
      if (durationFound === null) {
        warnings.push({ code: "duration_not_countable", message: `Could not sum stage minutes; expected ${context.durationMinutes}.` });
      } else if (durationFound !== context.durationMinutes) {
        errors.push({ code: "duration_mismatch", message: `Lesson stages sum to ${durationFound} minutes, but the lesson duration is ${context.durationMinutes} minutes.` });
      }
    }
  }

  // Curriculum-reference honesty.
  const curriculumReference = context.curriculumReferenceProvided
    ? "teacher-supplied" as const
    : "not-supplied-teacher-to-confirm" as const;
  const fullText = doc.sections.map((s) => `${s.heading} ${s.content}`).join("\n").toLowerCase();
  if (!context.curriculumReferenceProvided && !fullText.includes(TEACHER_CONFIRM_MARKER)) {
    warnings.push({ code: "teacher_confirm_missing", message: "No curriculum reference was supplied and outcomes are not marked teacher-to-confirm." });
  }
  if (/\b(officially approved|kicd approved|knEC|national examination paper)\b/i.test(fullText)) {
    warnings.push({ code: "official_claim", message: "Document appears to claim official approval/status; verify and remove if untrue." });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    repairs: [],
    checks: {
      requiredSections: { required: definition.requiredSections, missing },
      marks: { expected: context.totalMarks, found: marksFound, questionCount },
      lessons: { expected: context.lessons, found: lessonsFound },
      durationMinutes: { expected: context.durationMinutes, found: durationFound },
      curriculumReference,
    },
  };
}

/**
 * Deterministic, content-safe repairs: add missing required sections as
 * clearly-marked teacher placeholders, pad ragged tables, ensure disclaimer
 * and teacher-to-confirm notes. Never invents curriculum content or marks.
 * Returns the repairs applied (also merged into the validation report).
 */
export function repairDocument<T extends DocLike & { reviewNotes: string[]; disclaimer: string }>(
  doc: T,
  definition: DocumentTypeDefinition,
  context: ResolvedCbcContext,
  defaultDisclaimer: string,
): string[] {
  const repairs: string[] = [];
  for (const required of definition.requiredSections) {
    if (!doc.sections.some((s) => headingMatches(required, s.heading))) {
      doc.sections.push({
        heading: required,
        content: `[Teacher to complete — this required section was not generated. Add the ${required.toLowerCase()} here before use.]`,
        ...(definition.tableColumns && /table|grid|register/i.test(required)
          ? { rows: [definition.tableColumns] }
          : {}),
      });
      repairs.push(`Added missing required section "${required}" as a teacher-to-complete placeholder.`);
    }
  }
  for (const section of doc.sections) {
    if (section.rows && section.rows.length > 1) {
      const width = Math.max(...section.rows.map((r) => r.length));
      let padded = false;
      section.rows = section.rows.map((r) => {
        if (r.length < width) { padded = true; return [...r, ...Array(width - r.length).fill("")]; }
        return r;
      });
      if (padded) repairs.push(`Padded ragged table rows in "${section.heading}".`);
    }
  }
  if (!doc.disclaimer.trim()) {
    doc.disclaimer = defaultDisclaimer;
    repairs.push("Added standard review disclaimer.");
  }
  if (!context.curriculumReferenceProvided) {
    const note = "Curriculum reference data was not supplied: learning outcomes and any strand/sub-strand wording are teacher to confirm against the current official curriculum design before use.";
    if (!doc.reviewNotes.some((n) => n.toLowerCase().includes(TEACHER_CONFIRM_MARKER))) {
      doc.reviewNotes.push(note);
      repairs.push("Added teacher-to-confirm review note (no curriculum reference supplied).");
    }
  }
  return repairs;
}

/** Human-readable repair instruction for one AI repair pass. */
export function repairPrompt(report: ValidationReport): string {
  const lines = report.errors.map((e) => `- ${e.message}`);
  return [
    "The document you produced failed structural validation:",
    ...lines,
    "Return the COMPLETE corrected document as one JSON object in exactly the same shape as before.",
    "Fix every listed problem: include every required section, make question/criterion marks sum exactly to the requested total, match the requested lesson count, and make lesson stage minutes sum to the lesson duration.",
    "Do not invent official curriculum references, codes or approvals; mark unverified outcomes 'teacher to confirm'.",
  ].join("\n");
}
