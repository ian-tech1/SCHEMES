/**
 * Kenyan CBC education document-type registry (slice C).
 *
 * This registry is deliberately reference-free: it contains NO official
 * curriculum content (no strands, sub-strands, outcomes or codes copied from
 * any curriculum design). It only describes the *shape* of each document a
 * teacher may ask for. Any curriculum-specific content must come from the
 * teacher's input, an instruction profile, or retrieved knowledge sources —
 * otherwise generated outcomes are marked "teacher to confirm".
 */

export type DocumentCategory =
  | "planning"
  | "assessment"
  | "learner-support"
  | "records"
  | "school-management";

export type DocumentTypeDefinition = {
  /** Canonical id, e.g. "scheme-of-work". */
  id: string;
  label: string;
  category: DocumentCategory;
  description: string;
  /** Section headings a structurally complete document must contain (matched loosely). */
  requiredSections: string[];
  /** Suggested extra sections the model may add. */
  optionalSections?: string[];
  /** Column headers for the main table, when the document is table-led. */
  tableColumns?: string[];
  /** Prompt guidance specific to this type. */
  guidance: string;
  /** True when marks arithmetic must be validated (exams, CATs, ...). */
  marksBearing?: boolean;
  /** True when lesson-count arithmetic must be validated (schemes, plans). */
  lessonBearing?: boolean;
  /** Default export formats that suit this type (all formats still work). */
  preferredFormats: string[];
};

const def = (d: DocumentTypeDefinition): DocumentTypeDefinition => ({ optionalSections: [], ...d });

export const CBC_DOCUMENT_TYPES: DocumentTypeDefinition[] = [
  def({
    id: "scheme-of-work", label: "Scheme of Work", category: "planning",
    description: "Term scheme of work broken into weeks and lessons.",
    requiredSections: ["Overview", "Scheme of Work Table", "Assessment Summary", "Teacher Review Notes"],
    optionalSections: ["Resources Required", "Differentiation and Inclusion"],
    tableColumns: ["Week", "Lesson", "Strand / Sub-strand", "Specific Learning Outcomes", "Key Inquiry Questions", "Learning Experiences", "Learning Resources", "Assessment", "Reflection"],
    guidance: "Produce one table row per lesson (plus a header row) covering exactly the requested weeks × lessons per week when both are given. Outcomes must be measurable. Do not invent strand/sub-strand names or curriculum codes: use only what the teacher supplied, otherwise write the topic and mark the outcome 'teacher to confirm'.",
    lessonBearing: true, preferredFormats: ["docx", "pdf", "xlsx"],
  }),
  def({
    id: "lesson-plan", label: "Lesson Plan", category: "planning",
    description: "Single-lesson plan with timed stages.",
    requiredSections: ["Lesson Identification", "Specific Learning Outcomes", "Key Inquiry Questions", "Learning Resources", "Lesson Development", "Assessment", "Reflection"],
    optionalSections: ["Differentiation and Inclusion", "Homework / Extended Activity"],
    tableColumns: ["Stage", "Time (minutes)", "Teacher Activity", "Learner Activity", "Resources", "Assessment Check"],
    guidance: "Lesson Development must be a timed table whose stage minutes add up to the requested lesson duration. Outcomes measurable; include prior knowledge, core competencies and values only as generic labels the teacher can confirm, never invented curriculum codes.",
    lessonBearing: true, preferredFormats: ["docx", "pdf"],
  }),
  def({
    id: "lesson-notes", label: "Lesson Notes", category: "planning",
    description: "Learner-facing lesson notes with examples and exercises.",
    requiredSections: ["Topic Overview", "Key Concepts and Definitions", "Worked Examples", "Recap", "Exercises", "Answers"],
    optionalSections: ["Further Reading", "Common Misconceptions"],
    guidance: "Write clear learner notes at the requested grade level and language. Worked examples step by step. Exercises must have matching answers. Do not claim official curriculum approval.",
    preferredFormats: ["docx", "pdf", "pptx"],
  }),
  def({
    id: "exam", label: "Examination Paper", category: "assessment",
    description: "Practice examination paper with sections and mark allocations.",
    requiredSections: ["Instructions to Learners", "Section A", "Section B", "Marking Guide Summary"],
    optionalSections: ["Section C", "Materials Required"],
    tableColumns: ["Question", "Marks", "Topic / Strand", "Cognitive Level"],
    guidance: "Label clearly as a practice/school examination, never an official national examination. Every question carries its marks in brackets, e.g. (5 marks); question marks must sum exactly to the requested total. Balanced coverage and varied difficulty.",
    marksBearing: true, preferredFormats: ["docx", "pdf"],
  }),
  def({
    id: "cat", label: "CAT (Continuous Assessment Test)", category: "assessment",
    description: "Short continuous assessment test.",
    requiredSections: ["Instructions to Learners", "Questions", "Marking Guide Summary"],
    optionalSections: ["Teacher Notes"],
    guidance: "Short focused test for the requested topic and duration. Every question carries marks in brackets summing exactly to the requested total; include a compact marking guide.",
    marksBearing: true, preferredFormats: ["docx", "pdf"],
  }),
  def({
    id: "revision-paper", label: "Revision Paper", category: "assessment",
    description: "Revision questions with answer key.",
    requiredSections: ["Instructions", "Revision Questions", "Answer Key"],
    optionalSections: ["Revision Tips", "Topic Checklist"],
    guidance: "Varied difficulty, numbered questions each with marks in brackets summing to the requested total when given, and a full answer key aligned question-by-question.",
    marksBearing: true, preferredFormats: ["docx", "pdf"],
  }),
  def({
    id: "marking-scheme", label: "Marking Scheme", category: "assessment",
    description: "Detailed marking scheme with partial-credit rules.",
    requiredSections: ["General Marking Principles", "Marking Scheme Table", "Partial Credit and Alternatives", "Total Marks Check"],
    tableColumns: ["Question", "Expected Answer / Working", "Marks", "Notes"],
    guidance: "One table row per question/part with a numeric Marks column; the Marks column must sum exactly to the requested total. Include acceptable alternatives and partial-credit rules. State the total explicitly in Total Marks Check.",
    marksBearing: true, preferredFormats: ["docx", "pdf", "xlsx"],
  }),
  def({
    id: "rubric", label: "Assessment Rubric", category: "assessment",
    description: "Analytic rubric with performance levels.",
    requiredSections: ["Task / Assessment Overview", "Rubric Table", "Scoring Guidance"],
    optionalSections: ["Moderation Notes"],
    tableColumns: ["Criterion", "Exceeding Expectations", "Meeting Expectations", "Approaching Expectations", "Below Expectations", "Marks"],
    guidance: "Use the four CBC performance-level labels as column headings only; describe observable evidence per cell. If marks are requested, criterion marks must sum to the total. Do not invent official level descriptors — mark descriptors teacher to confirm.",
    marksBearing: true, preferredFormats: ["docx", "pdf", "xlsx"],
  }),
  def({
    id: "observation-checklist", label: "Observation Checklist", category: "assessment",
    description: "Learner observation checklist with rating scale.",
    requiredSections: ["Observation Focus", "Checklist Table", "Recording Guidance"],
    tableColumns: ["No.", "Observable Behaviour / Skill", "Always", "Sometimes", "Rarely", "Not Yet", "Evidence / Comment"],
    guidance: "Observable, single-behaviour checklist items (no compound items), a clear rating scale, space for evidence, and guidance on when/how to observe. Leave learner names as blank rows/placeholders.",
    preferredFormats: ["docx", "pdf", "xlsx"],
  }),
  def({
    id: "progress-report", label: "Learner Progress Report", category: "learner-support",
    description: "Narrative progress report per learning area.",
    requiredSections: ["Learner and Period Summary", "Progress by Learning Area", "Strengths", "Areas for Growth", "Recommendations", "Next Steps"],
    tableColumns: ["Learning Area", "Performance Level / Score", "Teacher Comment"],
    guidance: "Use only learner data the teacher supplied; use placeholders like [Learner Name] and [Score] for missing facts — never fabricate scores or levels. Balanced, evidence-based, constructive tone.",
    preferredFormats: ["docx", "pdf"],
  }),
  def({
    id: "report-comments", label: "Report Card Comments", category: "learner-support",
    description: "Bank of report-card comments by performance band.",
    requiredSections: ["How to Use These Comments", "Exceeding Expectations Comments", "Meeting Expectations Comments", "Approaching Expectations Comments", "Below Expectations Comments", "General / Class Teacher Comments"],
    guidance: "Provide several distinct, personalisable comments per band with [Name] placeholders. Constructive and specific; no invented learner facts. Keep each comment to 1–3 sentences.",
    preferredFormats: ["docx", "pdf", "xlsx"],
  }),
  def({
    id: "teaching-record", label: "Teaching Record / Record of Work Covered", category: "records",
    description: "Record of work covered against the scheme.",
    requiredSections: ["Record Table", "Coverage Summary", "Deviations and Catch-up Plan"],
    tableColumns: ["Week", "Date", "Lesson", "Topic Covered", "Outcomes Addressed", "Learner Response", "Remarks"],
    guidance: "Blank/placeholder dates and remarks for the teacher to complete; align rows to the requested weeks/lessons. Summarise coverage honestly with a catch-up plan for gaps.",
    lessonBearing: true, preferredFormats: ["docx", "pdf", "xlsx"],
  }),
  def({
    id: "attendance-register", label: "Attendance Register", category: "records",
    description: "Class attendance register grid.",
    requiredSections: ["Register Table", "Marking Key and Totals"],
    tableColumns: ["No.", "Learner Name", "Mon", "Tue", "Wed", "Thu", "Fri", "Present", "Absent", "Remarks"],
    guidance: "Provide numbered blank learner rows (requested class size, default 40) — never invent learner names. Include a marking key (present/absent/late) and totals columns with counting guidance. Attendance is recorded as counts/fractions, not invented percentages.",
    preferredFormats: ["xlsx", "docx", "pdf"],
  }),
  def({
    id: "remedial-plan", label: "Remedial / Intervention Plan", category: "learner-support",
    description: "Targeted remedial or intervention plan.",
    requiredSections: ["Identified Learning Gap", "Baseline Evidence", "Intervention Activities", "Timeline and Responsibilities", "Monitoring and Exit Criteria"],
    tableColumns: ["Week", "Focus Skill", "Activity", "Resources", "Success Check"],
    guidance: "Start from supplied evidence only (placeholders where missing). Small measurable steps, realistic timetable, clear exit criteria. No medical/diagnostic claims about learners.",
    preferredFormats: ["docx", "pdf"],
  }),
  def({
    id: "learner-support-plan", label: "Learner Support Plan (IEP-style)", category: "learner-support",
    description: "Individual learner support plan.",
    requiredSections: ["Learner Profile Summary", "Strengths and Interests", "Support Goals", "Strategies and Accommodations", "Roles and Review Schedule"],
    tableColumns: ["Goal", "Strategy / Accommodation", "Responsible Person", "Review Date", "Progress Evidence"],
    guidance: "Placeholders for all personal facts; goals measurable and strengths-based. This is a school support plan, not a medical diagnosis — say so. Involve parent/guardian and relevant specialists as roles, not invented names.",
    preferredFormats: ["docx", "pdf"],
  }),
  def({
    id: "project", label: "Learner Project Brief", category: "planning",
    description: "Project brief with milestones and rubric link.",
    requiredSections: ["Project Overview", "Driving Question", "Milestones and Timeline", "Deliverables", "Resources and Safety", "Assessment Criteria"],
    tableColumns: ["Milestone", "Task", "Due", "Evidence"],
    guidance: "Age-appropriate, locally resourced project; clear deliverables, safety notes for practical work, and assessment criteria that can pair with a rubric. Marks, if given, must sum across criteria.",
    marksBearing: true, preferredFormats: ["docx", "pdf", "pptx"],
  }),
  def({
    id: "timetable", label: "Class / School Timetable", category: "school-management",
    description: "Weekly timetable grid.",
    requiredSections: ["Timetable Grid", "Notes and Constraints"],
    tableColumns: ["Time", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
    guidance: "One row per period using supplied times/subjects; placeholders where staffing is unknown — never invent teacher names. Respect stated constraints (breaks, double lessons, assembly) and note clashes to resolve.",
    preferredFormats: ["xlsx", "docx", "pdf"],
  }),
  def({
    id: "professional-development", label: "Professional Development Plan / Session", category: "school-management",
    description: "Teacher professional development plan or session outline.",
    requiredSections: ["Focus and Rationale", "Objectives", "Session / Activity Plan", "Evidence of Impact", "Follow-up"],
    tableColumns: ["Activity", "Facilitator", "Duration", "Output"],
    guidance: "Practical, classroom-linked PD with observable outputs and follow-up coaching/peer observation. Placeholders for names/dates not supplied.",
    preferredFormats: ["docx", "pdf", "pptx"],
  }),
  def({
    id: "departmental-report", label: "Departmental Report", category: "school-management",
    description: "Department/subject report for school leadership.",
    requiredSections: ["Executive Summary", "Achievements", "Performance Analysis", "Challenges", "Recommendations and Action Plan"],
    tableColumns: ["Action", "Owner", "Timeline", "Success Indicator"],
    guidance: "Evidence-based; use only supplied figures, placeholders like [Mean Score] otherwise — never fabricate results. Action table with owners as roles.",
    preferredFormats: ["docx", "pdf"],
  }),
  def({
    id: "meeting-minutes", label: "Meeting Minutes", category: "school-management",
    description: "Structured meeting minutes with action items.",
    requiredSections: ["Meeting Details and Attendance", "Agenda", "Discussion and Decisions", "Action Items", "Any Other Business and Closure"],
    tableColumns: ["Action", "Responsible Person", "Deadline", "Status"],
    guidance: "Use supplied facts; placeholders for names, dates and decisions not supplied. Decisions and actions clearly separated; action table with role-based owners.",
    preferredFormats: ["docx", "pdf"],
  }),
  def({
    id: "school-document", label: "School Document (General)", category: "school-management",
    description: "General professional school document (letter, memo, proposal…).",
    requiredSections: ["Purpose", "Main Content", "Conclusion / Call to Action"],
    guidance: "Professional school document in the requested format for the stated audience. Placeholders for missing names/dates/figures rather than inventing them.",
    preferredFormats: ["docx", "pdf"],
  }),
];

export const CBC_DOCUMENT_TYPE_IDS = CBC_DOCUMENT_TYPES.map((t) => t.id);

/** Legacy type ids accepted before slice C, mapped to canonical ids. */
export const LEGACY_TYPE_ALIASES: Record<string, string> = {
  scheme: "scheme-of-work",
  notes: "lesson-notes",
  revision: "revision-paper",
  examination: "exam",
  report: "departmental-report",
  // "lesson-plan", "marking-scheme", "school-document" are already canonical.
};

export const ALL_DOCUMENT_TYPE_IDS = [
  ...CBC_DOCUMENT_TYPE_IDS,
  ...Object.keys(LEGACY_TYPE_ALIASES),
] as const;

export function canonicalDocumentType(type: string): string | null {
  const normalized = type.trim().toLowerCase();
  if (CBC_DOCUMENT_TYPE_IDS.includes(normalized)) return normalized;
  return LEGACY_TYPE_ALIASES[normalized] ?? null;
}

export function documentTypeDefinition(type: string): DocumentTypeDefinition | null {
  const canonical = canonicalDocumentType(type);
  return CBC_DOCUMENT_TYPES.find((t) => t.id === canonical) ?? null;
}

export function publicDocumentTypeCatalogue() {
  return CBC_DOCUMENT_TYPES.map((t) => ({
    id: t.id,
    label: t.label,
    category: t.category,
    description: t.description,
    requiredSections: t.requiredSections,
    tableColumns: t.tableColumns ?? null,
    marksBearing: Boolean(t.marksBearing),
    lessonBearing: Boolean(t.lessonBearing),
    preferredFormats: t.preferredFormats,
    aliases: Object.entries(LEGACY_TYPE_ALIASES)
      .filter(([, canonical]) => canonical === t.id)
      .map(([alias]) => alias),
  }));
}
