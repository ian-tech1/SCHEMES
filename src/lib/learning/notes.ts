// Structured notes engine for IAN TECH Schemes.
//
// This is the original "notes system" behind the Digital Library: every
// chapter follows one predictable template (outcomes -> inquiry -> 5E lesson
// flow -> worked example -> try it -> check yourself -> summary -> glossary),
// whether the content is typed by a teacher, extracted from supplied source
// text, or drafted by an AI from buildNotesAiPrompt() and then reviewed.
//
// Honesty rule: with no source text the engine emits a clearly-labelled
// scaffold (prompts to complete), never invented subject facts. With source
// text it only reorganises/extracts what was supplied.
import type { Book, Grade } from "./catalog.ts";

export type NotesLanguage = "en" | "sw" | "bilingual";
export type NotesAudience = "learner" | "teacher";

export interface NotesRequest {
  grade: Grade;
  subject: string;
  strand: string;
  subStrand?: string;
  /** Chapter / topic title, e.g. "Fractions of a quantity". */
  topic: string;
  learningOutcomes?: string[];
  keyInquiryQuestions?: string[];
  /** Teacher/scheme source material to structure. Optional. */
  sourceText?: string;
  language?: NotesLanguage;
  audience?: NotesAudience;
  estimatedMinutes?: number;
}

export interface NotesSection {
  id: string;
  heading: string;
  purpose: string;
  content: string[];
}

export interface GlossaryTerm { term: string; meaning: string }
export interface CheckQuestion { prompt: string; answerGuide: string }

export interface StructuredNotes {
  id: string;
  title: string;
  grade: Grade;
  subject: string;
  strand: string;
  subStrand: string;
  language: NotesLanguage;
  audience: NotesAudience;
  estimatedMinutes: number;
  /** True when no source text was supplied: sections are prompts to complete. */
  scaffoldOnly: boolean;
  learningOutcomes: string[];
  keyInquiryQuestions: string[];
  keyPoints: string[];
  sections: NotesSection[];
  workedExample: { title: string; steps: string[] };
  tryThis: string[];
  checkYourself: CheckQuestion[];
  summary: string[];
  glossary: GlossaryTerm[];
  /** What to revisit next, e.g. after a weak CEA strand. */
  revisionQueue: string[];
}

/** The one chapter template every generated note follows, in order. */
export const CHAPTER_TEMPLATE = [
  { id: "engage", heading: "Engage", purpose: "Hook: a real-life Kenyan situation that raises the key inquiry question." },
  { id: "explore", heading: "Explore", purpose: "Learners investigate, observe or try before being told the rule." },
  { id: "explain", heading: "Explain", purpose: "The core notes: definitions, rules and key points in simple language." },
  { id: "elaborate", heading: "Elaborate", purpose: "Apply the idea to a new situation; common mistakes are named here." },
  { id: "evaluate", heading: "Evaluate", purpose: "Quick check against the learning outcomes before moving on." },
] as const;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const slug = (s: string) => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "notes";
const uniq = (items: string[]) => [...new Set(items.map(clean).filter(Boolean))];

export function notesId(req: Pick<NotesRequest, "grade" | "subject" | "topic">) {
  return `g${req.grade}-${slug(req.subject)}-${slug(req.topic)}`;
}

function splitSentences(text: string): string[] {
  return (text.replace(/\r/g, "").match(/[^.!?\n]+[.!?]+|[^.!?\n]+$/g) ?? [])
    .map(clean).filter((s) => s.length > 12);
}

/** Extract structure that is actually present in supplied source text. */
export function extractFromSource(sourceText: string) {
  const lines = sourceText.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const bullets = lines.filter((l) => /^[-*•]\s+/.test(l)).map((l) => clean(l.replace(/^[-*•]\s+/, "")));
  const prose = lines.filter((l) => !/^[-*•#]\s*/.test(l)).join(" ");
  const sentences = splitSentences(prose);
  const glossary: GlossaryTerm[] = [];
  for (const s of sentences) {
    const m = s.match(/^([A-Z][A-Za-z]*(?: [A-Za-z][A-Za-z-]*){0,4}?)\s+(?:is|are|means)\s+(.+)$/);
    if (m && !glossary.some((g) => g.term.toLowerCase() === m[1].toLowerCase())) {
      glossary.push({ term: clean(m[1]), meaning: clean(m[2].replace(/[.]$/, "")) });
    }
  }
  const paragraphs = sourceText.split(/\n\s*\n/).map(clean).filter(Boolean);
  const keyPoints = uniq(bullets.length ? bullets : paragraphs.map((p) => splitSentences(p)[0] ?? p)).slice(0, 8);
  return {
    bullets,
    sentences,
    glossary: glossary.slice(0, 12),
    keyPoints,
    summary: uniq(sentences.slice(0, 2).concat(sentences.slice(-1))).slice(0, 3),
    wordCount: clean(sourceText).split(" ").filter(Boolean).length,
  };
}

function defaultOutcomes(req: NotesRequest): string[] {
  return [
    `Explain the main ideas in ${req.topic} in your own words.`,
    `Apply ${req.topic} to a real-life situation.`,
    `Answer check questions on ${req.topic} without looking at the notes.`,
  ];
}

/** Generate structured chapter notes from a request (+ optional source text). */
export function generateStructuredNotes(req: NotesRequest): StructuredNotes {
  if (!clean(req.subject) || !clean(req.strand) || !clean(req.topic)) {
    throw new Error("Notes request needs subject, strand and topic.");
  }
  const source = req.sourceText?.trim() ? extractFromSource(req.sourceText) : null;
  const outcomes = uniq(req.learningOutcomes?.length ? req.learningOutcomes : defaultOutcomes(req));
  const inquiry = uniq(req.keyInquiryQuestions?.length
    ? req.keyInquiryQuestions
    : [`Why does ${req.topic} matter in everyday life?`, `How can we use ${req.topic} correctly?`]);
  const keyPoints = source?.keyPoints ?? [];
  const scaffold = (text: string) => `[To complete] ${text}`;

  const sectionContent: Record<string, string[]> = {
    engage: [inquiry[0]],
    explore: source?.bullets.length ? source.bullets.slice(0, 4)
      : [scaffold(`Give learners a short activity or observation linked to ${req.topic} before explaining it.`)],
    explain: keyPoints.length ? keyPoints
      : [scaffold(`Write the core explanation of ${req.topic} here, one idea per bullet, in Grade ${req.grade} language.`)],
    elaborate: [scaffold(`Add a new example of ${req.topic} and name one common mistake learners make.`)],
    evaluate: outcomes.map((o) => `Can I… ${o.charAt(0).toLowerCase()}${o.slice(1)}`),
  };

  const glossary = source?.glossary ?? [];
  const checkYourself: CheckQuestion[] = [
    { prompt: `Explain ${req.topic} in your own words.`, answerGuide: keyPoints[0] ?? "Compare with the Explain section once completed." },
    ...glossary.slice(0, 3).map((g) => ({ prompt: `What does "${g.term}" mean?`, answerGuide: g.meaning })),
    { prompt: `Give one real-life example of ${req.topic}.`, answerGuide: "Any correct local example that uses the idea accurately." },
  ];

  const minutes = req.estimatedMinutes
    ?? (source ? Math.min(45, Math.max(5, Math.ceil(source.wordCount / 130))) : 20);

  return {
    id: notesId(req),
    title: clean(req.topic),
    grade: req.grade,
    subject: clean(req.subject),
    strand: clean(req.strand),
    subStrand: clean(req.subStrand ?? ""),
    language: req.language ?? "en",
    audience: req.audience ?? "learner",
    estimatedMinutes: Math.min(90, Math.max(5, Math.round(minutes))),
    scaffoldOnly: !source,
    learningOutcomes: outcomes,
    keyInquiryQuestions: inquiry,
    keyPoints,
    sections: CHAPTER_TEMPLATE.map((s) => ({ ...s, content: sectionContent[s.id] })),
    workedExample: {
      title: `Worked example: ${clean(req.topic)}`,
      steps: source?.sentences.length
        ? source.sentences.slice(0, 4)
        : [scaffold("Step 1: state what is given."), scaffold("Step 2: show the method."), scaffold("Step 3: give and check the answer.")],
    },
    tryThis: [`Try one question on ${req.topic} on your own, then compare your method with the worked example.`],
    checkYourself,
    summary: source?.summary.length ? source.summary
      : [scaffold(`Summarise ${req.topic} in three short sentences.`)],
    glossary,
    revisionQueue: [`Re-read the Explain section of ${clean(req.topic)}`, `Retake a CEA on ${clean(req.strand)}`],
  };
}

/** Convenience: notes scaffold for a catalogue book + strand. */
export function notesForBook(book: Book, strand: string, topic: string, extra: Partial<NotesRequest> = {}) {
  return generateStructuredNotes({ grade: book.grade, subject: book.subject, strand, topic, ...extra });
}

export interface NotesAiPrompt { system: string; user: string }

/**
 * Prompt for drafting a chapter with an AI provider. The model must return
 * ONLY JSON matching StructuredNotes, so parseNotesAiResponse can validate it
 * before anything is shown to learners. A teacher reviews before publishing.
 */
export function buildNotesAiPrompt(req: NotesRequest): NotesAiPrompt {
  const language = req.language === "sw" ? "Kiswahili"
    : req.language === "bilingual" ? "English with key terms also in Kiswahili" : "simple English";
  const source = req.sourceText?.trim()
    ? `\n\nSource material supplied by the teacher (structure THIS; do not add facts beyond it):\n"""\n${req.sourceText.trim().slice(0, 12000)}\n"""`
    : "\n\nNo source material supplied: write original notes from the Kenyan CBE curriculum knowledge for this grade; do not copy any textbook.";
  return {
    system: [
      "You write original Kenyan CBE (Competency-Based Education) chapter notes for IAN TECH Schemes.",
      `Write for Grade ${req.grade} learners in ${language}. Use Kenyan real-life examples (markets, matatus, farming, M-Pesa, school life).`,
      "Follow the 5E flow: Engage, Explore, Explain, Elaborate, Evaluate.",
      "Never copy textbook or website text. If unsure of a fact, leave that bullet out rather than inventing it.",
      "Reply with ONLY valid JSON, no markdown fences, matching the schema in the user message.",
    ].join(" "),
    user: [
      `Subject: ${req.subject}`, `Strand: ${req.strand}`,
      req.subStrand ? `Sub-strand: ${req.subStrand}` : "",
      `Chapter topic: ${req.topic}`,
      `Learning outcomes: ${(req.learningOutcomes?.length ? req.learningOutcomes : defaultOutcomes(req)).join("; ")}`,
      `Key inquiry questions: ${(req.keyInquiryQuestions?.length ? req.keyInquiryQuestions : [`Why does ${req.topic} matter?`]).join("; ")}`,
      `Target length: about ${req.estimatedMinutes ?? 20} minutes of learning.`,
      "",
      "Return JSON with exactly these fields:",
      JSON.stringify({
        title: "string", learningOutcomes: ["string"], keyInquiryQuestions: ["string"],
        keyPoints: ["5-8 short bullets"],
        sections: CHAPTER_TEMPLATE.map((s) => ({ id: s.id, heading: s.heading, purpose: s.purpose, content: ["string"] })),
        workedExample: { title: "string", steps: ["step-by-step strings"] },
        tryThis: ["string"],
        checkYourself: [{ prompt: "string", answerGuide: "string" }],
        summary: ["3 short sentences"],
        glossary: [{ term: "string", meaning: "string" }],
        revisionQueue: ["string"],
      }, null, 2),
      source,
    ].filter(Boolean).join("\n"),
  };
}

/** Validate a notes object (teacher-typed or AI-drafted). Returns issue list. */
export function validateStructuredNotes(notes: Partial<StructuredNotes>): string[] {
  const issues: string[] = [];
  if (!notes.title?.trim()) issues.push("title is missing");
  if (!notes.subject?.trim()) issues.push("subject is missing");
  if (!notes.learningOutcomes?.length) issues.push("learningOutcomes must not be empty");
  const ids = (notes.sections ?? []).map((s) => s.id);
  for (const s of CHAPTER_TEMPLATE) if (!ids.includes(s.id)) issues.push(`section "${s.id}" is missing`);
  for (const s of notes.sections ?? []) if (!s.content?.filter(Boolean).length) issues.push(`section "${s.id}" has no content`);
  if (!notes.workedExample?.steps?.filter(Boolean).length) issues.push("workedExample.steps must not be empty");
  if (!notes.checkYourself?.length) issues.push("checkYourself must not be empty");
  for (const q of notes.checkYourself ?? []) if (!q.prompt?.trim() || !q.answerGuide?.trim()) issues.push("every check question needs prompt and answerGuide");
  if (!notes.summary?.filter(Boolean).length) issues.push("summary must not be empty");
  return issues;
}

/** Parse + validate an AI reply into StructuredNotes, or throw with reasons. */
export function parseNotesAiResponse(text: string, req: NotesRequest): StructuredNotes {
  const json = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let parsed: Partial<StructuredNotes>;
  try { parsed = JSON.parse(json); } catch { throw new Error("AI notes reply was not valid JSON."); }
  const base = generateStructuredNotes(req);
  // Validate what the AI actually sent (subject comes from the request);
  // scaffold fallbacks must not mask an incomplete reply.
  const sentIssues = validateStructuredNotes({ ...parsed, subject: base.subject });
  if (sentIssues.length) throw new Error(`AI notes failed validation: ${sentIssues.join("; ")}`);
  const notes: StructuredNotes = {
    ...base, ...parsed,
    id: base.id, grade: req.grade, subject: base.subject, strand: base.strand,
    subStrand: base.subStrand, language: base.language, audience: base.audience,
    estimatedMinutes: base.estimatedMinutes, scaffoldOnly: false,
    title: clean(parsed.title ?? base.title),
  };
  const issues = validateStructuredNotes(notes);
  if (issues.length) throw new Error(`AI notes failed validation: ${issues.join("; ")}`);
  return notes;
}

/** Render notes as printable/shareable Markdown (PDF/print pipeline input). */
export function renderNotesMarkdown(notes: StructuredNotes): string {
  const list = (items: string[]) => items.map((i) => `- ${i}`).join("\n");
  return [
    `# ${notes.title}`,
    `Grade ${notes.grade} · ${notes.subject} · ${notes.strand}${notes.subStrand ? ` · ${notes.subStrand}` : ""} · about ${notes.estimatedMinutes} minutes`,
    notes.scaffoldOnly ? "\n> Scaffold only — complete the [To complete] parts before publishing." : "",
    "\n## Learning outcomes", list(notes.learningOutcomes),
    "\n## Key inquiry questions", list(notes.keyInquiryQuestions),
    ...notes.sections.flatMap((s) => [`\n## ${s.heading}`, list(s.content)]),
    `\n## ${notes.workedExample.title}`, notes.workedExample.steps.map((s, i) => `${i + 1}. ${s}`).join("\n"),
    "\n## Try this", list(notes.tryThis),
    "\n## Check yourself", notes.checkYourself.map((q, i) => `${i + 1}. ${q.prompt}\n   Answer guide: ${q.answerGuide}`).join("\n"),
    "\n## Summary", list(notes.summary),
    ...(notes.glossary.length ? ["\n## Glossary", list(notes.glossary.map((g) => `**${g.term}** — ${g.meaning}`))] : []),
    "\n## Revise next", list(notes.revisionQueue),
  ].filter(Boolean).join("\n") + "\n";
}
