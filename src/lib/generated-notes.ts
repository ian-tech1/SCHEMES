// Structured CBC generated notes — original, deterministic local fallback.
//
// Curriculum truth rule: grade/subject/strand/sub-strand and any factual
// content come ONLY from the teacher's request/source material. This module
// never invents KICD codes, page numbers, official wording, or curriculum
// facts. Where source material is missing it emits clearly-marked
// "[Teacher to complete: …]" scaffolds for the teacher to fill/edit, so a
// local (no-AI) document is complete in structure but honest in content.

export interface NotesRequest {
  grade: number;
  subject: string;
  strand: string;
  subStrand: string;
  term?: string;
  /** Teacher-supplied source material (textbook extract, own notes, etc.). */
  sourceMaterial?: string;
  /** Optional teacher-supplied key terms; never auto-invented. */
  keyTerms?: string[];
}

export interface NotesSection { heading: string; keyPoints: string[]; examples: string[] }
export interface GeneratedNotes {
  title: string;
  grade: number; subject: string; strand: string; subStrand: string; term: string;
  objectives: string[];
  keyVocabulary: { term: string; meaning: string }[];
  sections: NotesSection[];
  activities: string[];
  assessment: { question: string; answerGuide: string }[];
  homework: string[];
  summary: string[];
  source: "local" | "ai";
  /** True when any scaffold placeholder remains for the teacher to complete. */
  needsTeacherCompletion: boolean;
}

const clean = (s: unknown, max = 600): string =>
  typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "";
const list = (v: unknown, cap: number, max = 600): string[] =>
  (Array.isArray(v) ? v : []).map((x) => clean(x, max)).filter(Boolean).slice(0, cap);
const PLACEHOLDER = "[Teacher to complete:";

/** Split teacher source material into usable lines/sentences. */
function sourceLines(source: string): string[] {
  return source
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((l) => l.length >= 12)
    .slice(0, 40);
}

/** "Term — meaning" / "Term: meaning" lines become vocabulary, verbatim. */
function vocabularyFrom(source: string, keyTerms: string[]): { term: string; meaning: string }[] {
  const out: { term: string; meaning: string }[] = [];
  for (const line of source.split(/\r?\n/)) {
    const m = line.trim().match(/^([A-Za-z][A-Za-z /-]{1,40})\s*(?:—|–|:|-)\s+(.{8,})$/);
    if (m && !/^(example|note|activity|question|homework)$/i.test(m[1].trim()))
      out.push({ term: clean(m[1], 80), meaning: clean(m[2], 400) });
  }
  for (const term of keyTerms.map((t) => clean(t, 80)).filter(Boolean))
    if (!out.some((v) => v.term.toLowerCase() === term.toLowerCase()))
      out.push({ term, meaning: `${PLACEHOLDER} meaning of “${term}” from the approved text]` });
  return out.slice(0, 16);
}

function examplesFrom(lines: string[]): string[] {
  return lines.filter((l) => /^(example|e\.g\.|for instance)\b/i.test(l)).slice(0, 6);
}

/**
 * Rich deterministic local notes. Same input → same output, no network.
 * Structure is always complete; factual content is teacher-supplied or an
 * explicit placeholder — never fabricated curriculum content.
 */
export function createLocalNotes(req: NotesRequest): GeneratedNotes {
  const grade = Math.min(12, Math.max(1, Math.round(req.grade) || 7));
  const subject = clean(req.subject, 80) || "Subject";
  const strand = clean(req.strand, 120) || "Strand";
  const subStrand = clean(req.subStrand, 160) || strand;
  const term = clean(req.term ?? "", 40) || "Term 1 2027";
  const source = typeof req.sourceMaterial === "string" ? req.sourceMaterial.slice(0, 20000) : "";
  const lines = sourceLines(source);
  const examples = examplesFrom(lines);
  const keyPoints = lines.filter((l) => !examples.includes(l));
  const vocabulary = vocabularyFrom(source, req.keyTerms ?? []);
  const hasSource = keyPoints.length > 0;

  const chunk = (arr: string[], n: number): string[][] => {
    const out: string[][] = [];
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  };
  const sections: NotesSection[] = hasSource
    ? chunk(keyPoints, 4).slice(0, 6).map((points, i) => ({
        heading: i === 0 ? subStrand : `${subStrand} — part ${i + 1}`,
        keyPoints: points,
        examples: i === 0 ? examples : [],
      }))
    : [{
        heading: subStrand,
        keyPoints: [
          `${PLACEHOLDER} main idea 1 of ${subStrand} from the approved ${subject} text]`,
          `${PLACEHOLDER} main idea 2 — steps, rules or parts, in teaching order]`,
          `${PLACEHOLDER} main idea 3 — how learners apply it in a familiar Kenyan context]`,
        ],
        examples: examples.length ? examples : [`${PLACEHOLDER} one worked example, solved step by step]`],
      }];
  if (hasSource && !examples.length)
    sections[0].examples = [`${PLACEHOLDER} one worked example, solved step by step]`];

  const notes: GeneratedNotes = {
    title: `Grade ${grade} ${subject} Notes — ${subStrand}`,
    grade, subject, strand, subStrand, term,
    objectives: [
      `By the end of the lesson, the learner should be able to explain the key ideas in ${subStrand}.`,
      `By the end of the lesson, the learner should be able to use the key vocabulary of ${subStrand} correctly.`,
      `By the end of the lesson, the learner should be able to apply ${subStrand} in a familiar example and explain the reasoning.`,
    ],
    keyVocabulary: vocabulary.length ? vocabulary
      : [{ term: subStrand, meaning: `${PLACEHOLDER} meaning from the approved text]` }],
    sections,
    activities: [
      `In pairs, learners discuss: what do we already know about ${subStrand}?`,
      `Learners work through the example(s) above, then try a similar task on their own.`,
      `Groups present one answer each; the class checks the reasoning, not only the final answer.`,
    ],
    assessment: [
      { question: `Explain ${subStrand} in your own words.`, answerGuide: "Accept a correct explanation using the key vocabulary; check against the approved text." },
      { question: `Give one example of ${subStrand} and show your working/reasoning.`, answerGuide: "Award method and correct final answer; accept valid alternative examples." },
      { question: `What is one common mistake in ${subStrand}, and how do you avoid it?`, answerGuide: `${PLACEHOLDER} common mistake from class experience]` },
    ],
    homework: [
      `Revise the key points on ${subStrand} and write the key vocabulary with meanings.`,
      `Find one example of ${subStrand} at home or in the school compound and write two sentences about it.`,
    ],
    summary: [
      `${subStrand} is part of ${strand} in Grade ${grade} ${subject}.`,
      "Learners can explain it, use its vocabulary, and apply it in a new example.",
    ],
    source: "local",
    needsTeacherCompletion: false,
  };
  notes.needsTeacherCompletion = JSON.stringify(notes).includes(PLACEHOLDER);
  return notes;
}

/** Prompt for AI providers: structure + hard anti-hallucination rules. */
export function buildNotesPrompt(req: NotesRequest): string {
  return [
    `Write CBC learner notes as JSON only, for Grade ${req.grade} ${clean(req.subject, 80)}, strand "${clean(req.strand, 120)}", sub-strand "${clean(req.subStrand, 160)}", ${clean(req.term ?? "Term 1 2027", 40)}.`,
    "Use ONLY the teacher source material below for facts. Do not invent KICD codes, page numbers, official curriculum wording, textbook references, or facts not in the source.",
    "If the source does not cover a required part, write \"[Teacher to complete: …]\" instead of inventing content.",
    'JSON shape: {"objectives":[3 strings starting "By the end of the lesson, the learner should be able to"],',
    '"keyVocabulary":[{"term","meaning"}], "sections":[{"heading","keyPoints":[],"examples":[]}],',
    '"activities":[], "assessment":[{"question","answerGuide"}], "homework":[], "summary":[]}',
    "At least 2 sections, each with key points and at least 1 worked example; at least 3 assessment questions with answer guides.",
    "Teacher source material:",
    (req.sourceMaterial ?? "").slice(0, 12000) || "(none supplied — scaffold with placeholders)",
  ].join("\n");
}

export interface NotesValidation { ok: boolean; errors: string[]; notes?: GeneratedNotes }

/**
 * Validate AI-returned notes before showing/saving. Rejects missing
 * structure and hallucinated-curriculum markers; caller falls back to
 * createLocalNotes on !ok so generation never ends empty.
 */
export function validateAiNotes(raw: unknown, req: NotesRequest): NotesValidation {
  const errors: string[] = [];
  const rec = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = JSON.stringify(raw ?? "");
  if (/\bKICD\b[^"]{0,40}\b(code|ref|page)\b/i.test(text) || /\bpage\s+\d+\b/i.test(text) ||
      /official(ly)?\s+(approved|prescribed)\s+by/i.test(text))
    errors.push("invented curriculum reference (code/page/official claim)");
  const objectives = list(rec.objectives, 6, 300);
  if (objectives.length < 3) errors.push("fewer than 3 objectives");
  const sectionsIn = Array.isArray(rec.sections) ? rec.sections : [];
  const sections: NotesSection[] = sectionsIn.slice(0, 8).map((s) => {
    const r = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    return { heading: clean(r.heading, 160) || clean(req.subStrand, 160), keyPoints: list(r.keyPoints, 10, 800), examples: list(r.examples, 6, 1000) };
  }).filter((s) => s.keyPoints.length);
  if (sections.length < 2) errors.push("fewer than 2 sections with key points");
  if (sections.some((s) => !s.examples.length)) errors.push("a section has no example");
  const assessmentIn = Array.isArray(rec.assessment) ? rec.assessment : [];
  const assessment = assessmentIn.slice(0, 10).map((a) => {
    const r = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
    return { question: clean(r.question, 600), answerGuide: clean(r.answerGuide, 1000) };
  }).filter((a) => a.question && a.answerGuide);
  if (assessment.length < 3) errors.push("fewer than 3 assessment questions with answer guides");
  const activities = list(rec.activities, 8, 600);
  const homework = list(rec.homework, 6, 600);
  if (!activities.length) errors.push("no activities");
  if (!homework.length) errors.push("no homework");
  if (errors.length) return { ok: false, errors };
  const local = createLocalNotes(req);
  const vocabIn = Array.isArray(rec.keyVocabulary) ? rec.keyVocabulary : [];
  const keyVocabulary = vocabIn.slice(0, 16).map((v) => {
    const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return { term: clean(r.term, 80), meaning: clean(r.meaning, 500) };
  }).filter((v) => v.term && v.meaning);
  const notes: GeneratedNotes = {
    ...local,
    objectives, sections, assessment, activities, homework,
    keyVocabulary: keyVocabulary.length ? keyVocabulary : local.keyVocabulary,
    summary: list(rec.summary, 6, 500).length ? list(rec.summary, 6, 500) : local.summary,
    source: "ai",
    needsTeacherCompletion: text.includes(PLACEHOLDER),
  };
  return { ok: true, errors: [], notes };
}

/** Editable-preview / download Markdown (teacher edits before saving). */
export function notesToMarkdown(n: GeneratedNotes): string {
  const bullets = (items: string[]) => items.map((i) => `- ${i}`).join("\n");
  return [
    `# ${n.title}`,
    `Grade ${n.grade} · ${n.subject} · Strand: ${n.strand} · Sub-strand: ${n.subStrand} · ${n.term}`,
    "", "## Learning objectives", bullets(n.objectives),
    "", "## Key vocabulary", n.keyVocabulary.map((v) => `- **${v.term}** — ${v.meaning}`).join("\n"),
    ...n.sections.flatMap((s) => ["", `## ${s.heading}`, bullets(s.keyPoints),
      ...(s.examples.length ? ["", "### Examples", bullets(s.examples)] : [])]),
    "", "## Activities", bullets(n.activities),
    "", "## Assessment", n.assessment.map((a, i) => `${i + 1}. ${a.question}\n   - Answer guide: ${a.answerGuide}`).join("\n"),
    "", "## Homework", bullets(n.homework),
    "", "## Summary", bullets(n.summary),
    "", n.needsTeacherCompletion
      ? "Teacher: complete every [Teacher to complete: …] part and check against the current KICD design before use."
      : "Check against the current KICD design before use.",
  ].join("\n");
}

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Word-openable HTML (.doc) export — same content as the preview. */
export function notesToWordHtml(n: GeneratedNotes): string {
  const ul = (items: string[]) => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
  return [
    `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(n.title)}</title></head><body>`,
    `<h1>${esc(n.title)}</h1>`,
    `<p>Grade ${n.grade} · ${esc(n.subject)} · Strand: ${esc(n.strand)} · Sub-strand: ${esc(n.subStrand)} · ${esc(n.term)}</p>`,
    `<h2>Learning objectives</h2>${ul(n.objectives)}`,
    `<h2>Key vocabulary</h2>${ul(n.keyVocabulary.map((v) => `${v.term} — ${v.meaning}`))}`,
    ...n.sections.map((s) => `<h2>${esc(s.heading)}</h2>${ul(s.keyPoints)}${s.examples.length ? `<h3>Examples</h3>${ul(s.examples)}` : ""}`),
    `<h2>Activities</h2>${ul(n.activities)}`,
    `<h2>Assessment</h2><ol>${n.assessment.map((a) => `<li>${esc(a.question)}<br><em>Answer guide: ${esc(a.answerGuide)}</em></li>`).join("")}</ol>`,
    `<h2>Homework</h2>${ul(n.homework)}`,
    `<h2>Summary</h2>${ul(n.summary)}`,
    `</body></html>`,
  ].join("\n");
}

/** Structured export payload for the existing PDF renderer / print view. */
export function notesExportData(n: GeneratedNotes): {
  fileName: string; title: string; meta: Record<string, string>;
  blocks: { heading: string; lines: string[] }[]; markdown: string; wordHtml: string;
} {
  const slug = `${n.subject}-${n.subStrand}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return {
    fileName: `grade${n.grade}-${slug || "notes"}-notes`,
    title: n.title,
    meta: { grade: String(n.grade), subject: n.subject, strand: n.strand, subStrand: n.subStrand, term: n.term, source: n.source },
    blocks: [
      { heading: "Learning objectives", lines: n.objectives },
      { heading: "Key vocabulary", lines: n.keyVocabulary.map((v) => `${v.term} — ${v.meaning}`) },
      ...n.sections.map((s) => ({ heading: s.heading, lines: [...s.keyPoints, ...s.examples.map((e) => `Example: ${e}`)] })),
      { heading: "Activities", lines: n.activities },
      { heading: "Assessment", lines: n.assessment.map((a, i) => `${i + 1}. ${a.question} (Answer guide: ${a.answerGuide})`) },
      { heading: "Homework", lines: n.homework },
      { heading: "Summary", lines: n.summary },
    ],
    markdown: notesToMarkdown(n),
    wordHtml: notesToWordHtml(n),
  };
}
