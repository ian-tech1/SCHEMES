// Structured CBC past-paper / exam / CAT generation — original,
// deterministic local fallback.
//
// Curriculum truth rule (same as generated-notes): grade/subject/strand and
// every factual question/answer come ONLY from the teacher's request/source
// material. This module never invents KICD codes, page numbers, official
// wording, or curriculum facts. Missing content stays as clearly-marked
// "[Teacher to complete: …]" scaffolds, so a local (no-AI) paper is complete
// in structure — sections, marks, marking scheme — but honest in content.

export type ExamKind = "exam" | "cat";
export type Difficulty = "easy" | "moderate" | "hard" | "mixed";
export type QuestionType =
  | "multiple-choice" | "true-false" | "short-answer" | "structured" | "extended";

export interface ExamRequest {
  kind?: ExamKind;
  grade: number;
  subject: string;
  strand: string;
  subStrand?: string;
  term?: string;
  durationMinutes?: number;
  totalMarks?: number;
  difficulty?: Difficulty;
  /** Topics/sub-strands to spread questions across; never auto-invented. */
  topics?: string[];
  /** Teacher-supplied source: notes, Q:/A: pairs, "Term — meaning" lines. */
  sourceMaterial?: string;
  questionTypes?: QuestionType[];
  schoolName?: string;
}

export interface ExamQuestion {
  number: number;
  type: QuestionType;
  difficulty: Exclude<Difficulty, "mixed">;
  marks: number;
  prompt: string;
  options?: string[]; // multiple-choice only, exactly 4
  answer: string;
  markingGuide: string[]; // award points; count never exceeds marks
}
export interface ExamSection {
  title: string;
  instructions: string;
  marks: number;
  questions: ExamQuestion[];
}
export interface GeneratedExam {
  title: string;
  kind: ExamKind;
  grade: number; subject: string; strand: string; subStrand: string; term: string;
  durationMinutes: number;
  totalMarks: number;
  difficulty: Difficulty;
  instructions: string[];
  sections: ExamSection[];
  markingScheme: { number: number; marks: number; answer: string; guide: string[] }[];
  source: "local" | "ai";
  needsTeacherCompletion: boolean;
}

const clean = (s: unknown, max = 600): string =>
  typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "";
const list = (v: unknown, cap: number, max = 600): string[] =>
  (Array.isArray(v) ? v : []).map((x) => clean(x, max)).filter(Boolean).slice(0, cap);
const PLACEHOLDER = "[Teacher to complete:";
const TYPES: QuestionType[] = ["multiple-choice", "true-false", "short-answer", "structured", "extended"];

export interface NormalizedExamRequest {
  kind: ExamKind; grade: number; subject: string; strand: string; subStrand: string;
  term: string; durationMinutes: number; totalMarks: number; difficulty: Difficulty;
  topics: string[]; sourceMaterial: string; questionTypes: QuestionType[]; schoolName: string;
}

export function normalizeExamRequest(req: ExamRequest): NormalizedExamRequest {
  const kind: ExamKind = req.kind === "cat" ? "cat" : "exam";
  const totalMarks = Math.min(kind === "cat" ? 50 : 100,
    Math.max(kind === "cat" ? 5 : 10, Math.round(req.totalMarks ?? (kind === "cat" ? 20 : 50)) || (kind === "cat" ? 20 : 50)));
  const strand = clean(req.strand, 120) || "Strand";
  const subStrand = clean(req.subStrand ?? "", 160) || strand;
  const topics = list(req.topics ?? [], 12, 160);
  const questionTypes = (req.questionTypes ?? []).filter((t) => TYPES.includes(t));
  return {
    kind,
    grade: Math.min(12, Math.max(1, Math.round(req.grade) || 7)),
    subject: clean(req.subject, 80) || "Subject",
    strand, subStrand,
    term: clean(req.term ?? "", 40) || "Term 1 2027",
    durationMinutes: Math.min(240, Math.max(10,
      Math.round(req.durationMinutes ?? (kind === "cat" ? 30 : 90)) || (kind === "cat" ? 30 : 90))),
    totalMarks,
    difficulty: (["easy", "moderate", "hard", "mixed"] as const).includes(req.difficulty as Difficulty)
      ? (req.difficulty as Difficulty) : "mixed",
    topics: topics.length ? topics : [subStrand],
    sourceMaterial: typeof req.sourceMaterial === "string" ? req.sourceMaterial.slice(0, 30000) : "",
    questionTypes: questionTypes.length ? questionTypes : TYPES,
    schoolName: clean(req.schoolName ?? "", 120),
  };
}

/** Spread `marks` over `count` questions as evenly as possible; sums exactly. */
function distributeMarks(marks: number, count: number): number[] {
  const base = Math.floor(marks / count);
  const extra = marks - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface BlueprintSection {
  title: string; instructions: string; marks: number;
  specs: { type: QuestionType; difficulty: Exclude<Difficulty, "mixed">; marks: number }[];
}

/**
 * Exam blueprint: Section A objective 40%, B short/structured 40%,
 * C extended 20% (CAT: A/B only). Question marks always sum to totalMarks.
 */
export function examBlueprint(req: ExamRequest): BlueprintSection[] {
  const r = normalizeExamRequest(req);
  const pick = (wanted: QuestionType[], fallback: QuestionType): QuestionType =>
    wanted.find((t) => r.questionTypes.includes(t)) ?? fallback;
  const diff = (section: number, i: number): Exclude<Difficulty, "mixed"> => {
    if (r.difficulty !== "mixed") return r.difficulty;
    if (section === 0) return i % 3 === 2 ? "moderate" : "easy";
    if (section === 1) return i % 4 === 3 ? "hard" : "moderate";
    return i % 2 ? "moderate" : "hard";
  };
  const build = (title: string, instructions: string, marks: number, count: number,
    types: QuestionType[], section: number): BlueprintSection => ({
    title, instructions, marks,
    specs: distributeMarks(marks, count).map((m, i) => ({
      type: types[i % types.length], difficulty: diff(section, i), marks: m,
    })),
  });

  if (r.kind === "cat") {
    const a = Math.max(2, Math.round(r.totalMarks * 0.5));
    const b = r.totalMarks - a;
    return [
      build("Section A: Objective questions", "Answer all questions. Choose the best answer.", a,
        Math.min(15, a), [pick(["multiple-choice"], "multiple-choice"), pick(["true-false"], "multiple-choice")], 0),
      build("Section B: Short-answer questions", "Answer all questions in the spaces provided.", b,
        Math.max(1, Math.min(8, Math.round(b / 2), b)),
        [pick(["short-answer"], "short-answer"), pick(["structured"], "short-answer")], 1),
    ];
  }
  const a = Math.round(r.totalMarks * 0.4);
  const c = Math.round(r.totalMarks * 0.2);
  const b = r.totalMarks - a - c;
  return [
    build("Section A: Objective questions", "Answer all questions. Choose the best answer.", a,
      Math.min(20, a), [pick(["multiple-choice"], "multiple-choice"), pick(["true-false"], "multiple-choice")], 0),
    build("Section B: Structured questions", "Answer all questions. Show your working/reasoning where required.", b,
      Math.max(2, Math.min(10, Math.round(b / 3), b)),
      [pick(["short-answer"], "short-answer"), pick(["structured"], "short-answer")], 1),
    build("Section C: Extended questions", "Answer all questions. Write clear, well-organised answers with examples.", c,
      Math.max(1, Math.min(4, Math.round(c / 5), c)), [pick(["extended"], "extended")], 2),
  ];
}

// --- Teacher source parsing (verbatim only) ---
interface SourceBank {
  qa: { question: string; answer: string }[];
  vocab: { term: string; meaning: string }[];
  statements: string[];
  examples: string[];
}
function parseSource(source: string): SourceBank {
  const qa: SourceBank["qa"] = [];
  const vocab: SourceBank["vocab"] = [];
  const statements: string[] = [];
  const examples: string[] = [];
  let pendingQ = "";
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const inline = line.match(/^(?:Q|Question)\s*[:.)-]\s*(.+?)\s*\|\s*(?:A|Answer)\s*[:.)-]\s*(.+)$/i);
    if (inline) { qa.push({ question: clean(inline[1], 600), answer: clean(inline[2], 1000) }); continue; }
    const q = line.match(/^(?:Q|Question)\s*[:.)-]\s*(.+)$/i);
    if (q) { pendingQ = clean(q[1], 600); continue; }
    const a = line.match(/^(?:A|Answer)\s*[:.)-]\s*(.+)$/i);
    if (a && pendingQ) { qa.push({ question: pendingQ, answer: clean(a[1], 1000) }); pendingQ = ""; continue; }
    if (/^(example|e\.g\.|for instance)\b/i.test(line)) { examples.push(clean(line, 800)); continue; }
    const v = line.match(/^([A-Za-z][A-Za-z /-]{1,40})\s*(?:—|–|:|-)\s+(.{8,})$/);
    if (v && !/^(note|activity|homework)$/i.test(v[1].trim())) {
      vocab.push({ term: clean(v[1], 80), meaning: clean(v[2], 500) }); continue;
    }
    for (const s of line.split(/(?<=[.!?])\s+/)) {
      const t = clean(s.replace(/^[-*•\d.)\s]+/, ""), 800);
      if (t.length >= 20) statements.push(t);
    }
  }
  return { qa: qa.slice(0, 40), vocab: vocab.slice(0, 30), statements: statements.slice(0, 60), examples: examples.slice(0, 20) };
}

function guideFor(answer: string, marks: number, fallback: string): string[] {
  const points = answer.split(/(?<=[.!?;])\s+/).map((p) => clean(p, 400)).filter((p) => p.length >= 8);
  const guide = (points.length ? points : [answer]).slice(0, Math.max(1, marks));
  while (guide.length < Math.min(marks, 4)) guide.push(fallback);
  return guide.map((g, i) => `${i === guide.length - 1 && marks > guide.length ? marks - guide.length + 1 : 1} mark${marks > 1 ? "s" : ""}: ${g}`);
}

function localQuestion(spec: BlueprintSection["specs"][number], index: number,
  r: NormalizedExamRequest, bank: SourceBank): Omit<ExamQuestion, "number"> {
  const topic = r.topics[index % r.topics.length];
  const qa = bank.qa.length ? bank.qa[index % bank.qa.length] : undefined;
  const voc = bank.vocab.length ? bank.vocab[index % bank.vocab.length] : undefined;
  const stmt = bank.statements.length ? bank.statements[index % bank.statements.length] : undefined;
  const ex = bank.examples.length ? bank.examples[index % bank.examples.length] : undefined;
  const base = { type: spec.type, difficulty: spec.difficulty, marks: spec.marks };

  switch (spec.type) {
    case "multiple-choice": {
      if (voc) {
        const others = bank.vocab.filter((v) => v.term !== voc.term).map((v) => v.meaning);
        const distractors = [0, 1, 2].map((k) =>
          others[(index + k) % Math.max(1, others.length)] ??
          `${PLACEHOLDER} a wrong but plausible meaning of ${voc.term}]`);
        const options = [...distractors];
        const at = index % 4;
        options.splice(at, 0, voc.meaning);
        const answer = `${"ABCD"[at]}. ${voc.meaning}`;
        return { ...base, prompt: `What is the meaning of “${voc.term}” in ${topic}?`, options,
          answer, markingGuide: guideFor(answer, spec.marks, "Award only for the correct option.") };
      }
      const options = ["A", "B", "C", "D"].map((l) => `${PLACEHOLDER} option ${l} for ${topic}]`);
      return { ...base, prompt: `${PLACEHOLDER} multiple-choice question on ${topic} from the approved ${r.subject} material]`,
        options, answer: `${PLACEHOLDER} correct option letter and text]`,
        markingGuide: guideFor(`${PLACEHOLDER} correct option]`, spec.marks, "Award only for the correct option.") };
    }
    case "true-false": {
      if (stmt) return { ...base, prompt: `State whether true or false: ${stmt}`,
        answer: "True", markingGuide: guideFor(`True — ${stmt}`, spec.marks, "Award for the correct judgement.") };
      return { ...base, prompt: `${PLACEHOLDER} true/false statement on ${topic}]`,
        answer: `${PLACEHOLDER} True or False, with the corrected statement if false]`,
        markingGuide: guideFor(`${PLACEHOLDER} correct judgement]`, spec.marks, "Award for the correct judgement.") };
    }
    case "short-answer": {
      if (qa) return { ...base, prompt: qa.question, answer: qa.answer,
        markingGuide: guideFor(qa.answer, spec.marks, "Award for a correct point in the learner's own words.") };
      if (stmt) return { ...base, prompt: `Explain the following idea in your own words: ${stmt}`,
        answer: stmt, markingGuide: guideFor(stmt, spec.marks, "Award for a correct point in the learner's own words.") };
      return { ...base, prompt: `${PLACEHOLDER} short-answer question on ${topic}]`,
        answer: `${PLACEHOLDER} expected answer from the approved material]`,
        markingGuide: guideFor(`${PLACEHOLDER} expected point]`, spec.marks, "Award for a correct point.") };
    }
    case "structured": {
      if (ex) return { ...base, prompt: `Study this example from ${topic} and show, step by step, how the answer is obtained: ${ex}`,
        answer: ex, markingGuide: guideFor(ex, spec.marks, "Award method marks for each correct step, even if the final answer slips.") };
      if (qa) return { ...base, prompt: `${qa.question} Show your working/reasoning.`, answer: qa.answer,
        markingGuide: guideFor(qa.answer, spec.marks, "Award method marks for each correct step.") };
      if (stmt) return { ...base, prompt: `Using ${topic}, explain and give one example: ${stmt}`,
        answer: stmt, markingGuide: guideFor(stmt, spec.marks, "Award for explanation and a valid example.") };
      return { ...base, prompt: `${PLACEHOLDER} structured question on ${topic}, with parts (a) and (b)]`,
        answer: `${PLACEHOLDER} worked answer]`,
        markingGuide: guideFor(`${PLACEHOLDER} method point]`, spec.marks, "Award method marks for each correct step.") };
    }
    case "extended": {
      const points = bank.statements.slice(index % Math.max(1, bank.statements.length),
        (index % Math.max(1, bank.statements.length)) + 4);
      const answer = points.length ? points.join(" ")
        : `${PLACEHOLDER} main points on ${topic} from the approved material, with examples]`;
      return { ...base,
        prompt: `Discuss ${topic} in Grade ${r.grade} ${r.subject}. In your answer, explain the key ideas, give examples from class material, and state why it is important.`,
        answer, markingGuide: guideFor(answer, spec.marks,
          "Award for a relevant point supported by an example; accept valid alternative points.") };
    }
  }
}

function finalize(r: NormalizedExamRequest, sections: ExamSection[], source: "local" | "ai"): GeneratedExam {
  let n = 0;
  for (const s of sections) {
    for (const q of s.questions) q.number = ++n;
    s.marks = s.questions.reduce((sum, q) => sum + q.marks, 0);
  }
  const exam: GeneratedExam = {
    title: `Grade ${r.grade} ${r.subject} ${r.kind === "cat" ? "CAT" : "Exam Paper"} — ${r.term}`,
    kind: r.kind, grade: r.grade, subject: r.subject, strand: r.strand, subStrand: r.subStrand,
    term: r.term, durationMinutes: r.durationMinutes, totalMarks: r.totalMarks, difficulty: r.difficulty,
    instructions: [
      `Time: ${r.durationMinutes} minutes. Total marks: ${r.totalMarks}.`,
      "Answer all questions.",
      "Write your name, class and date at the top of the answer paper.",
      "Show your working/reasoning where a question requires it.",
    ],
    sections,
    markingScheme: sections.flatMap((s) => s.questions.map((q) =>
      ({ number: q.number, marks: q.marks, answer: q.answer, guide: q.markingGuide }))),
    source, needsTeacherCompletion: false,
  };
  exam.needsTeacherCompletion = JSON.stringify(exam).includes(PLACEHOLDER);
  return exam;
}

/** Deterministic local paper from teacher source only; never ends empty. */
export function createLocalExam(req: ExamRequest): GeneratedExam {
  const r = normalizeExamRequest(req);
  const bank = parseSource(r.sourceMaterial);
  let index = 0;
  const seen = new Map<string, number>();
  const angles = ["the definition", "an example", "a real-life application", "the reasoning", "a common mistake to avoid"];
  const sections = examBlueprint(r).map((sec) => ({
    title: sec.title, instructions: sec.instructions, marks: sec.marks,
    questions: sec.specs.map((spec) => {
      const q = localQuestion(spec, index++, r, bank);
      // Small source banks cycle; vary repeats by focus angle instead of
      // printing the identical question twice. Teacher edits before use.
      const key = q.prompt.toLowerCase();
      const repeat = seen.get(key) ?? 0;
      seen.set(key, repeat + 1);
      if (repeat > 0) q.prompt = `${q.prompt} (Focus on ${angles[(repeat - 1) % angles.length]}.)`;
      return { number: 0, ...q };
    }),
  }));
  return finalize(r, sections, "local");
}

/** Prompt for AI providers: exact blueprint + hard anti-hallucination rules. */
export function buildExamPrompt(req: ExamRequest): string {
  const r = normalizeExamRequest(req);
  const blueprint = examBlueprint(r).map((s) =>
    `${s.title} (${s.marks} marks): ${s.specs.map((q) => `${q.type}/${q.difficulty}/${q.marks}m`).join(", ")}`).join("\n");
  return [
    `Write a CBC Grade ${r.grade} ${r.subject} ${r.kind === "cat" ? "CAT" : "exam paper"} as JSON only. Strand "${r.strand}", sub-strand "${r.subStrand}", ${r.term}, ${r.durationMinutes} minutes, total ${r.totalMarks} marks.`,
    "Use ONLY the teacher source material below for facts, questions and answers. Do not invent KICD codes, page numbers, official curriculum wording, textbook references, or facts not in the source.",
    "If the source does not cover a required question, write \"[Teacher to complete: …]\" for its prompt/answer instead of inventing content.",
    "Follow this blueprint exactly — same sections, same question count, types, difficulty and marks per question:",
    blueprint,
    'JSON shape: {"sections":[{"title","instructions","questions":[{"type","difficulty","marks","prompt","options"(multiple-choice only, exactly 4),"answer","markingGuide":[award points]}]}]}',
    "Every question must have an answer and a marking guide whose award points add up to its marks. No duplicate questions.",
    "Teacher source material:",
    r.sourceMaterial.slice(0, 16000) || "(none supplied — scaffold with placeholders)",
  ].join("\n");
}

export interface ExamValidation { ok: boolean; errors: string[]; exam?: GeneratedExam }

/**
 * Validate AI-returned paper before showing/saving. Rejects wrong marks
 * total, missing answers/guides, bad MCQ options, duplicates and
 * hallucinated-curriculum markers; caller falls back to createLocalExam.
 */
export function validateAiExam(raw: unknown, req: ExamRequest): ExamValidation {
  const r = normalizeExamRequest(req);
  const errors: string[] = [];
  const rec = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = JSON.stringify(raw ?? "");
  if (/\bKICD\b[^"]{0,40}\b(code|ref|page)\b/i.test(text) || /\bpage\s+\d+\b/i.test(text) ||
      /official(ly)?\s+(approved|prescribed)\s+by/i.test(text))
    errors.push("invented curriculum reference (code/page/official claim)");
  if (!r.sourceMaterial.trim() && !text.includes(PLACEHOLDER))
    errors.push("no teacher source supplied but AI returned factual questions without placeholders");

  const blueprint = examBlueprint(r);
  const expectedCount = blueprint.reduce((n, s) => n + s.specs.length, 0);
  const sectionsIn = Array.isArray(rec.sections) ? rec.sections : [];
  const seen = new Set<string>();
  let total = 0, count = 0;
  const sections: ExamSection[] = sectionsIn.slice(0, 6).map((s, si) => {
    const sr = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    const questionsIn = Array.isArray(sr.questions) ? sr.questions : [];
    const questions: ExamQuestion[] = questionsIn.map((q) => {
      const qr = (q && typeof q === "object" ? q : {}) as Record<string, unknown>;
      const type = TYPES.includes(qr.type as QuestionType) ? (qr.type as QuestionType) : "short-answer";
      const difficulty = (["easy", "moderate", "hard"] as const).includes(qr.difficulty as never)
        ? (qr.difficulty as ExamQuestion["difficulty"]) : "moderate";
      const marks = Math.round(Number(qr.marks) || 0);
      const prompt = clean(qr.prompt, 1200);
      const answer = clean(qr.answer, 2000);
      const markingGuide = list(qr.markingGuide, 12, 600);
      const options = type === "multiple-choice" ? list(qr.options, 4, 500) : undefined;
      count++; total += marks;
      if (!prompt || !answer) errors.push("a question is missing prompt or answer");
      if (!markingGuide.length) errors.push("a question has no marking guide");
      if (marks < 1) errors.push("a question has invalid marks");
      const key = prompt.toLowerCase().replace(/\W+/g, " ").trim();
      if (key && seen.has(key)) errors.push("duplicate question");
      seen.add(key);
      if (type === "multiple-choice") {
        if (!options || options.length !== 4 || new Set(options.map((o) => o.toLowerCase())).size !== 4)
          errors.push("multiple-choice question without 4 distinct options");
        else if (!/^[A-D]\b/i.test(answer) && !options.some((o) => answer.toLowerCase().includes(o.toLowerCase())))
          errors.push("multiple-choice answer does not match an option");
      }
      return { number: 0, type, difficulty, marks, prompt, options, answer, markingGuide };
    });
    return {
      title: clean(sr.title, 160) || blueprint[si]?.title || `Section ${si + 1}`,
      instructions: clean(sr.instructions, 400) || blueprint[si]?.instructions || "Answer all questions.",
      marks: 0, questions,
    };
  }).filter((s) => s.questions.length);
  if (sections.length < 2) errors.push("fewer than 2 sections");
  if (count !== expectedCount) errors.push(`question count ${count} does not match blueprint ${expectedCount}`);
  if (total !== r.totalMarks) errors.push(`marks total ${total} does not equal ${r.totalMarks}`);
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };
  return { ok: true, errors: [], exam: finalize(r, sections, "ai") };
}

const typeLabel = (t: QuestionType): string =>
  ({ "multiple-choice": "Multiple choice", "true-false": "True/False", "short-answer": "Short answer",
     structured: "Structured", extended: "Extended" })[t];

/** Printable learner paper (no answers). */
export function examPaperMarkdown(e: GeneratedExam): string {
  return [
    `# ${e.title}`,
    `Grade ${e.grade} · ${e.subject} · Strand: ${e.strand} · Sub-strand: ${e.subStrand} · ${e.term}`,
    "", "Name: ______________________  Class: ____________  Date: ____________",
    "", "## Instructions", ...e.instructions.map((i) => `- ${i}`),
    ...e.sections.flatMap((s) => ["", `## ${s.title} (${s.marks} marks)`, s.instructions, "",
      ...s.questions.flatMap((q) => [
        `${q.number}. ${q.prompt} (${q.marks} mark${q.marks === 1 ? "" : "s"})`,
        ...(q.options ? q.options.map((o, i) => `   ${"ABCD"[i]}. ${o}`) : []),
        "",
      ])]),
    `**Total: ${e.totalMarks} marks**`,
  ].join("\n");
}

/** Marking scheme — keep separate from the learner paper. */
export function markingSchemeMarkdown(e: GeneratedExam): string {
  return [
    `# Marking Scheme — ${e.title}`,
    `Total: ${e.totalMarks} marks · ${e.durationMinutes} minutes`,
    "", ...e.markingScheme.flatMap((m) => [
      `## Question ${m.number} (${m.marks} mark${m.marks === 1 ? "" : "s"})`,
      `Answer: ${m.answer}`,
      ...m.guide.map((g) => `- ${g}`), "",
    ]),
    e.needsTeacherCompletion
      ? "Teacher: complete every [Teacher to complete: …] part and check against the current KICD design before use."
      : "Check against the current KICD design before use.",
  ].join("\n");
}

/** Editable preview: paper first, marking scheme after a clear break. */
export function examToMarkdown(e: GeneratedExam): string {
  return `${examPaperMarkdown(e)}\n\n---\n\n${markingSchemeMarkdown(e)}`;
}

/** Blueprint summary lines for the outline/preview header. */
export function examBlueprintLines(req: ExamRequest): string[] {
  const r = normalizeExamRequest(req);
  return [
    `${r.kind === "cat" ? "CAT" : "Exam"}: ${r.totalMarks} marks · ${r.durationMinutes} minutes · ${r.difficulty} · ${r.term}`,
    ...examBlueprint(r).map((s) =>
      `${s.title} — ${s.marks} marks, ${s.specs.length} question(s): ${[...new Set(s.specs.map((q) => typeLabel(q.type)))].join(", ")}`),
    "Marking scheme with answer + award points for every question",
  ];
}

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Word-openable HTML (.doc): paper, page break, marking scheme. */
export function examToWordHtml(e: GeneratedExam): string {
  const section = (s: ExamSection) =>
    `<h2>${esc(s.title)} (${s.marks} marks)</h2><p><em>${esc(s.instructions)}</em></p>` +
    s.questions.map((q) =>
      `<p><strong>${q.number}.</strong> ${esc(q.prompt)} <em>(${q.marks} mark${q.marks === 1 ? "" : "s"})</em></p>` +
      (q.options ? `<ol type="A">${q.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ol>` : "")).join("");
  return [
    `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(e.title)}</title></head><body>`,
    `<h1>${esc(e.title)}</h1>`,
    `<p>Grade ${e.grade} · ${esc(e.subject)} · Strand: ${esc(e.strand)} · Sub-strand: ${esc(e.subStrand)} · ${esc(e.term)}</p>`,
    `<p>Name: ______________________&nbsp;&nbsp;Class: ____________&nbsp;&nbsp;Date: ____________</p>`,
    `<h2>Instructions</h2><ul>${e.instructions.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`,
    ...e.sections.map(section),
    `<p><strong>Total: ${e.totalMarks} marks</strong></p>`,
    `<br clear="all" style="page-break-before:always">`,
    `<h1>Marking Scheme — ${esc(e.title)}</h1>`,
    ...e.markingScheme.map((m) =>
      `<h2>Question ${m.number} (${m.marks} mark${m.marks === 1 ? "" : "s"})</h2><p>Answer: ${esc(m.answer)}</p><ul>${m.guide.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>`),
    `</body></html>`,
  ].join("\n");
}

/**
 * Word HTML from the teacher's EDITED preview Markdown, so edits are carried
 * into the .doc (headings, bold, lists, plain lines; everything escaped).
 */
export function editedMarkdownToWordHtml(markdown: string, title: string): string {
  const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const body = markdown.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return "";
    if (t === "---") return `<br clear="all" style="page-break-before:always">`;
    const h = t.match(/^(#{1,3})\s+(.*)$/);
    if (h) return `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`;
    if (/^[-*]\s+/.test(t)) return `<p>• ${inline(t.replace(/^[-*]\s+/, ""))}</p>`;
    return `<p>${inline(t)}</p>`;
  }).join("\n");
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>\n${body}\n</body></html>`;
}

/** Structured export payload for the existing PDF renderer / print view. */
export function examExportData(e: GeneratedExam): {
  fileName: string; title: string; meta: Record<string, string>;
  blocks: { heading: string; lines: string[] }[];
  markdown: string; paperMarkdown: string; markingSchemeMarkdown: string; wordHtml: string;
} {
  const slug = `${e.subject}-${e.subStrand}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return {
    fileName: `grade${e.grade}-${slug || "exam"}-${e.kind}`,
    title: e.title,
    meta: { grade: String(e.grade), subject: e.subject, strand: e.strand, subStrand: e.subStrand,
      term: e.term, durationMinutes: String(e.durationMinutes), totalMarks: String(e.totalMarks),
      difficulty: e.difficulty, source: e.source },
    blocks: [
      { heading: "Instructions", lines: e.instructions },
      ...e.sections.map((s) => ({ heading: `${s.title} (${s.marks} marks)`,
        lines: s.questions.map((q) => `${q.number}. ${q.prompt} (${q.marks}m)` +
          (q.options ? ` Options: ${q.options.map((o, i) => `${"ABCD"[i]}. ${o}`).join(" | ")}` : "")) })),
      { heading: "Marking scheme", lines: e.markingScheme.map((m) =>
        `${m.number}. (${m.marks}m) ${m.answer} — ${m.guide.join("; ")}`) },
    ],
    markdown: examToMarkdown(e),
    paperMarkdown: examPaperMarkdown(e),
    markingSchemeMarkdown: markingSchemeMarkdown(e),
    wordHtml: examToWordHtml(e),
  };
}
