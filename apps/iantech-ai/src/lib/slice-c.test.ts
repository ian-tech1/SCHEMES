import { describe, expect, it, vi } from "vitest";
import {
  CBC_DOCUMENT_TYPES, canonicalDocumentType, documentTypeDefinition,
} from "@/lib/cbc/document-types";
import { GenerationInputSchema, resolveCbcContext } from "@/lib/cbc/schema";
import { buildSystemPrompt, buildUserPrompt } from "@/lib/cbc/prompts";
import {
  extractBracketMarks, repairDocument, validateDocument,
} from "@/lib/cbc/validate";
import { generateDocument, regenerateSection, type GenerationDeps } from "@/lib/generation";
import { exportDocument, normalizeExportDocument } from "@/lib/export";
import { listZipEntries } from "@/lib/export/zip";
import { isMissingSchemaError } from "@/lib/cbc/documents";

const REQUIRED_TYPE_IDS = [
  "scheme-of-work", "lesson-plan", "lesson-notes", "exam", "cat",
  "revision-paper", "marking-scheme", "rubric", "observation-checklist",
  "progress-report", "report-comments", "teaching-record",
  "attendance-register", "remedial-plan", "learner-support-plan", "project",
  "timetable", "professional-development", "departmental-report",
  "meeting-minutes",
];

function mockChat(contents: string[]): GenerationDeps {
  let call = 0;
  return {
    loadProfile: async () => null,
    retrieve: async () => [],
    completeChat: vi.fn(async () => ({
      result: {
        content: contents[Math.min(call++, contents.length - 1)],
        provider: "mock", model: "mock-1",
        promptTokens: 100, completionTokens: 200, finishReason: "stop",
      },
      providerId: 1,
    })),
  };
}

function schemeDoc(lessons: number) {
  return JSON.stringify({
    title: "Grade 5 Mathematics Scheme",
    documentType: "scheme-of-work",
    summary: "Term scheme.",
    sections: [
      { heading: "Overview", content: "Overview text." },
      {
        heading: "Scheme of Work Table", content: "",
        rows: [
          ["Week", "Lesson", "Topic"],
          ...Array.from({ length: lessons }, (_, i) => [String(Math.floor(i / 5) + 1), String(i + 1), "Fractions (teacher to confirm)"]),
        ],
      },
      { heading: "Assessment Summary", content: "Weekly checks." },
      { heading: "Teacher Review Notes", content: "Confirm outcomes (teacher to confirm)." },
    ],
    sources: [], reviewNotes: [], disclaimer: "",
  });
}

describe("CBC document type registry", () => {
  it("covers every required Kenyan CBC document type", () => {
    const ids = CBC_DOCUMENT_TYPES.map((t) => t.id);
    for (const id of REQUIRED_TYPE_IDS) expect(ids).toContain(id);
    for (const type of CBC_DOCUMENT_TYPES) {
      expect(type.requiredSections.length).toBeGreaterThan(1);
      expect(type.guidance.length).toBeGreaterThan(40);
    }
  });

  it("maps legacy aliases to canonical types", () => {
    expect(canonicalDocumentType("scheme")).toBe("scheme-of-work");
    expect(canonicalDocumentType("examination")).toBe("exam");
    expect(canonicalDocumentType("notes")).toBe("lesson-notes");
    expect(canonicalDocumentType("lesson-plan")).toBe("lesson-plan");
    expect(canonicalDocumentType("nonsense")).toBeNull();
  });
});

describe("CBC generation input", () => {
  it("accepts CBC fields and resolves aliases/defaults", () => {
    const input = GenerationInputSchema.parse({
      type: "scheme", grade: "Grade 5", subject: "Mathematics", term: "Term 1",
      year: 2026, weeks: 12, lessonsPerWeek: 5, topic: "Fractions",
      durationMinutes: 40, detailLevel: "detailed", language: "English",
    });
    const context = resolveCbcContext(input);
    expect(context.country).toBe("Kenya");
    expect(context.curriculum).toContain("CBC");
    expect(context.learningArea).toBe("Mathematics");
    expect(context.lessons).toBe(60);
    expect(context.curriculumReferenceProvided).toBe(false);
  });

  it("prompt forbids inventing official curriculum references", () => {
    const definition = documentTypeDefinition("scheme-of-work")!;
    const input = GenerationInputSchema.parse({ type: "scheme-of-work", grade: "Grade 5" });
    const context = resolveCbcContext(input);
    const system = buildSystemPrompt(definition, context);
    expect(system).toContain("Do NOT invent official curriculum references");
    expect(system).toContain("teacher to confirm");
    expect(buildUserPrompt(input, definition, context)).toContain("No curriculum reference supplied");
  });

  it("prompt grounds in teacher-supplied curriculum reference when present", () => {
    const definition = documentTypeDefinition("lesson-plan")!;
    const input = GenerationInputSchema.parse({
      type: "lesson-plan", curriculumReference: "Outcome: add fractions with same denominator.",
    });
    const context = resolveCbcContext(input);
    expect(buildSystemPrompt(definition, context)).toContain("teacher supplied curriculum reference");
    expect(buildUserPrompt(input, definition, context)).toContain("TEACHER-SUPPLIED CURRICULUM REFERENCE");
  });
});

describe("structural validators", () => {
  it("extracts bracket marks and flags total mismatch", () => {
    expect(extractBracketMarks("Q1 (5 marks) Q2 [10 mks]")).toEqual([5, 10]);
    const definition = documentTypeDefinition("exam")!;
    const context = resolveCbcContext(
      GenerationInputSchema.parse({ type: "exam", totalMarks: 50, questionCount: 2 }),
    );
    const report = validateDocument({
      title: "Exam",
      sections: [
        { heading: "Instructions to Learners", content: "Answer all." },
        { heading: "Section A", content: "1. Add. (5 marks)\n2. Subtract. (10 marks)" },
        { heading: "Section B", content: "3. Explain. (5 marks)" },
        { heading: "Marking Guide Summary", content: "Guide (teacher to confirm)." },
      ],
    }, definition, context);
    expect(report.valid).toBe(false);
    expect(report.checks.marks).toMatchObject({ expected: 50, found: 20 });
    expect(report.errors.map((e) => e.code)).toContain("marks_total_mismatch");
  });

  it("validates lesson-plan stage minutes", () => {
    const definition = documentTypeDefinition("lesson-plan")!;
    const context = resolveCbcContext(
      GenerationInputSchema.parse({ type: "lesson-plan", durationMinutes: 40 }),
    );
    const sections = definition.requiredSections.map((heading) => ({
      heading, content: "Content (teacher to confirm).",
      rows: heading === "Lesson Development"
        ? [["Stage", "Time (minutes)", "Teacher Activity"], ["Intro", "5", "Ask"], ["Main", "30", "Teach"], ["Close", "5", "Check"]]
        : undefined,
    }));
    const report = validateDocument({ title: "Plan", sections }, definition, context);
    expect(report.checks.durationMinutes).toMatchObject({ expected: 40, found: 40 });
    expect(report.valid).toBe(true);
  });

  it("repair adds missing sections and teacher-confirm notes without inventing content", () => {
    const definition = documentTypeDefinition("rubric")!;
    const context = resolveCbcContext(GenerationInputSchema.parse({ type: "rubric" }));
    const doc = {
      title: "Rubric",
      sections: [{ heading: "Rubric Table", content: "", rows: [["Criterion", "Marks"], ["Accuracy", "10", "extra"]] }],
      reviewNotes: [] as string[], disclaimer: "",
    };
    const repairs = repairDocument(doc, definition, context, "Draft disclaimer.");
    expect(doc.sections.map((s) => s.heading)).toContain("Scoring Guidance");
    expect(doc.sections.find((s) => s.heading === "Scoring Guidance")!.content).toContain("Teacher to complete");
    expect(doc.reviewNotes.join(" ")).toContain("teacher to confirm");
    expect(doc.disclaimer).toBe("Draft disclaimer.");
    expect(repairs.length).toBeGreaterThan(2);
  });
});

describe("generateDocument with mocked AI", () => {
  it("generates a validated scheme with metadata and teacher-confirm items", async () => {
    const deps = mockChat([schemeDoc(10)]);
    const result = await generateDocument(
      GenerationInputSchema.parse({
        type: "scheme", grade: "Grade 5", learningArea: "Mathematics",
        term: "Term 1", year: 2026, weeks: 2, lessonsPerWeek: 5, topic: "Fractions",
      }),
      "owner-1", deps,
    );
    expect(result.document.documentType).toBe("scheme-of-work");
    expect(result.document.validation.valid).toBe(true);
    expect(result.document.validation.checks.lessons).toMatchObject({ expected: 10, found: 10 });
    expect(result.document.metadata).toMatchObject({
      country: "Kenya", grade: "Grade 5", learningArea: "Mathematics",
      curriculumReference: "not-supplied-teacher-to-confirm", requestedType: "scheme",
    });
    expect(result.document.teacherConfirm.length).toBeGreaterThan(0);
    expect(result.usage).toEqual({ promptTokens: 100, completionTokens: 200 });
  });

  it("runs one AI repair pass when marks do not sum, keeping the better document", async () => {
    const exam = (marks: number[]) => JSON.stringify({
      title: "Practice Exam", summary: "s",
      sections: [
        { heading: "Instructions to Learners", content: "Answer all questions." },
        { heading: "Section A", content: marks.map((m, i) => `${i + 1}. Question. (${m} marks)`).join("\n") },
        { heading: "Section B", content: "Extended response in Section A." },
        { heading: "Marking Guide Summary", content: "Guide (teacher to confirm)." },
      ],
      sources: [], reviewNotes: [], disclaimer: "Draft.",
    });
    const deps = mockChat([exam([10, 10]), exam([20, 30])]);
    const result = await generateDocument(
      GenerationInputSchema.parse({ type: "exam", totalMarks: 50, grade: "Grade 6" }),
      "owner-1", deps,
    );
    expect(deps.completeChat).toHaveBeenCalledTimes(2);
    expect(result.document.validation.valid).toBe(true);
    expect(result.document.validation.checks.marks.found).toBe(50);
    expect(result.document.validation.repairs.join(" ")).toContain("repair pass");
    expect(result.usage.promptTokens).toBe(200);
  });

  it("returns validation errors when repair cannot fix the document", async () => {
    const deps = mockChat([schemeDoc(3)]);
    const result = await generateDocument(
      GenerationInputSchema.parse({ type: "scheme-of-work", weeks: 2, lessonsPerWeek: 5, repair: false }),
      "owner-1", deps,
    );
    expect(result.document.validation.valid).toBe(false);
    expect(result.document.validation.errors.map((e) => e.code)).toContain("lesson_count_mismatch");
  });

  it("regenerates a single section with mocked AI", async () => {
    const deps = mockChat([JSON.stringify({ heading: "Exercises", content: "1. Harder question. (5 marks)" })]);
    const result = await regenerateSection({
      type: "lesson-notes", documentTitle: "Fractions Notes",
      section: { heading: "Exercises", content: "1. Easy question." },
      instruction: "Make the questions harder",
    }, deps);
    expect(result.section.content).toContain("Harder question");
    expect(result.provider).toBe("mock");
  });
});

describe("exports", () => {
  const doc = normalizeExportDocument({
    title: "Grade 5 Mathematics Scheme",
    documentType: "scheme-of-work",
    summary: "Term 1 scheme.",
    sections: [
      { heading: "Overview", content: "Fractions overview." },
      {
        heading: "Scheme of Work Table", content: "",
        rows: [["Week", "Lesson", "Topic"], ["1", "1", "Fractions"], ["1", "2", "Decimals"]],
      },
    ],
    sources: [], reviewNotes: ["Check pacing."],
    teacherConfirm: ["Outcomes teacher to confirm."],
    disclaimer: "Draft; review before use.",
    metadata: { grade: "Grade 5", learningArea: "Mathematics", curriculumReference: "not-supplied-teacher-to-confirm" },
  }, { title: "Fallback", documentType: "scheme-of-work" });

  it("exports every format with correct signatures", async () => {
    const docx = await exportDocument(doc, "docx");
    expect(docx.data.subarray(0, 2).toString()).toBe("PK");
    expect(listZipEntries(docx.data)).toContain("word/document.xml");
    expect(docx.fileName).toBe("Grade-5-Mathematics-Scheme.docx");

    const pdf = await exportDocument(doc, "pdf");
    expect(pdf.data.subarray(0, 4).toString()).toBe("%PDF");
    expect(pdf.data.length).toBeGreaterThan(1500);

    const xlsx = await exportDocument(doc, "xlsx");
    expect(xlsx.data.subarray(0, 2).toString()).toBe("PK");
    expect(listZipEntries(xlsx.data).some((n) => n.startsWith("xl/worksheets/"))).toBe(true);

    const pptx = await exportDocument(doc, "pptx");
    expect(pptx.data.subarray(0, 2).toString()).toBe("PK");
    const entries = listZipEntries(pptx.data);
    expect(entries).toContain("[Content_Types].xml");
    expect(entries).toContain("ppt/presentation.xml");
    expect(entries).toContain("ppt/slides/slide1.xml");
    expect(entries).toContain("ppt/theme/theme1.xml");
    const slideXml = pptx.data.toString("utf8");
    expect(slideXml).toContain("Grade 5 Mathematics Scheme");
    expect(slideXml).toContain("<a:tbl>");

    const md = await exportDocument(doc, "md");
    expect(md.data.toString()).toContain("| Week | Lesson | Topic |");
    expect(md.data.toString()).toContain("Teacher to Confirm");

    const txt = await exportDocument(doc, "txt");
    expect(txt.data.toString()).toContain("Scheme of Work Table");

    const csv = await exportDocument(doc, "csv");
    expect(csv.data.toString()).toContain('"Week","Lesson","Topic"');
  });
});

describe("pre-migration fallback detection", () => {
  it("recognises undefined table/column errors only", () => {
    expect(isMissingSchemaError({ code: "42P01" })).toBe(true);
    expect(isMissingSchemaError({ code: "42703" })).toBe(true);
    expect(isMissingSchemaError({ code: "23505" })).toBe(false);
    expect(isMissingSchemaError(new Error("boom"))).toBe(false);
  });
});
