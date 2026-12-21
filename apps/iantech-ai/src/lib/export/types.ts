export const EXPORT_FORMATS = ["docx", "pdf", "xlsx", "pptx", "md", "txt", "csv"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export type ExportSection = { heading: string; content: string; rows?: string[][] };
export type ExportDocument = {
  title: string;
  documentType: string;
  summary: string;
  sections: ExportSection[];
  sources: { title: string; reference: string }[];
  reviewNotes: string[];
  teacherConfirm: string[];
  disclaimer: string;
  metadata: Record<string, unknown>;
};

export const EXPORT_CONTENT_TYPES: Record<ExportFormat, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
};

export function isExportFormat(value: string): value is ExportFormat {
  return (EXPORT_FORMATS as readonly string[]).includes(value);
}

export function safeFileName(title: string): string {
  return (
    title.normalize("NFKD").replace(/[^\w -]/g, "").trim().replace(/\s+/g, "-").slice(0, 100) ||
    "document"
  );
}

/** Normalise any stored document_json shape into a safe export document. */
export function normalizeExportDocument(
  raw: Record<string, unknown> | null | undefined,
  fallback: { title: string; documentType: string },
): ExportDocument {
  const doc = (raw ?? {}) as Record<string, unknown>;
  const sections = Array.isArray(doc.sections)
    ? doc.sections.map((section) => {
        const s = (section ?? {}) as Record<string, unknown>;
        return {
          heading: String(s.heading || "Section"),
          content: String(s.content || ""),
          rows: Array.isArray(s.rows)
            ? s.rows.map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : [String(row ?? "")]))
            : undefined,
        };
      })
    : [];
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.map(String).filter(Boolean) : [];
  return {
    title: String(doc.title || fallback.title),
    documentType: String(doc.documentType || fallback.documentType),
    summary: String(doc.summary || ""),
    sections,
    sources: Array.isArray(doc.sources)
      ? doc.sources.map((s) => {
          const source = (s ?? {}) as Record<string, unknown>;
          return { title: String(source.title || ""), reference: String(source.reference || "") };
        })
      : [],
    reviewNotes: strings(doc.reviewNotes),
    teacherConfirm: strings(doc.teacherConfirm),
    disclaimer: String(doc.disclaimer || "Draft; review before use."),
    metadata: (doc.metadata as Record<string, unknown>) ?? {},
  };
}

/** Ordered human-readable metadata lines (grade, learning area, term…). */
export function metadataLines(doc: ExportDocument): [string, string][] {
  const labels: [string, string][] = [
    ["schoolName", "School"], ["country", "Country"], ["curriculum", "Curriculum"],
    ["grade", "Grade"], ["className", "Class"], ["learningArea", "Learning Area"],
    ["strand", "Strand"], ["substrand", "Sub-strand"], ["topic", "Topic"],
    ["term", "Term"], ["year", "Year"], ["weeks", "Weeks"],
    ["lessonsPerWeek", "Lessons / Week"], ["lessons", "Total Lessons"],
    ["durationMinutes", "Duration (minutes)"], ["totalMarks", "Total Marks"],
    ["language", "Language"],
  ];
  const lines: [string, string][] = [["Document Type", doc.documentType]];
  for (const [key, label] of labels) {
    const value = doc.metadata[key];
    if (value !== null && value !== undefined && String(value).trim() !== "") {
      lines.push([label, String(value)]);
    }
  }
  if (doc.metadata.curriculumReference === "not-supplied-teacher-to-confirm") {
    lines.push(["Curriculum Reference", "Not supplied — outcomes teacher to confirm"]);
  }
  return lines;
}
