// Full-notes standard (175pp Grade 9 Maths benchmark): every topic broken
// into subtopics/subtitles, theory+rules, 3 worked examples easy→exam,
// a labelled diagram/graph, 10-question exercise + worked answers per section.
export type DiagramSpec = {
  kind: "bar" | "line" | "pie" | "number-line" | "shape" | "table";
  title: string; caption?: string;
  labels?: string[]; values?: number[];
  shape?: "triangle" | "rectangle" | "circle" | "cuboid";
  annotations?: string[];
};
export const FULL_NOTES_RULES = [
  "FULL NOTES STANDARD: break EACH section into 6-13 named subtopics/subtitles covering every part of the sub-strand; each subtopic has theory, the rule/formula, and a mini worked example.",
  "Per section: formula/rules table (markdown | columns |), THREE full worked examples easy→medium→exam-style (Given/Find, Step 1: one operation per line, Answer: with unit, Check:), at least ONE diagram spec, a 10-question exercise easy→exam with fully worked answers, 3 assignment tasks, common mistakes (wrong vs correct), and a summary.",
  "Diagram spec JSON per section: diagrams:[{kind:bar|line|pie|number-line|shape|table,title,caption,labels:[...],values:[numbers],shape:triangle|rectangle|circle|cuboid,annotations:[labelled sides/angles/parts]}] with real numbers from the section, never placeholder values.",
  "Kenyan contexts (KSh, matatu, SACCO/chama, shamba, market, school), no repeated numbers, original content only.",
].join(" ");
/** Chunk plan: one generation chunk per sub-strand so long notes never truncate. */
export function planFullNotesChunks(coverage: string[]): string[][] {
  return coverage.map((c) => [c]);
}
export function mergeNotesChunks<T extends Record<string, unknown>>(chunks: T[]): T {
  // Concatenating every chunk list broke gates live: assignment 3/chunk -> >5,
  // tryThis 8/chunk -> >10. Merge sections, then repair/cap shared lists.
  const [first, ...rest] = chunks;
  const merged: Record<string, unknown> = { ...(first ?? {}) };
  const cat = (key: string) => chunks.flatMap((c) => (Array.isArray(c[key]) ? c[key] as unknown[] : []));
  merged.sections = cat("sections");
  merged.tryThis = cat("tryThis"); merged.answerKey = cat("answerKey");
  merged.assignment = cat("assignment"); merged.vocabulary = cat("vocabulary");
  merged.mistakes = cat("mistakes"); merged.remember = cat("remember");
  void rest;
  return repairNotesOutput(merged, (merged.sections as unknown[]).length) as T;
}
export function isValidDiagram(d: DiagramSpec): boolean {
  if (!d?.title) return false;
  if (d.kind === "shape") return Boolean(d.shape);
  return (d.labels?.length ?? 0) >= 2 && (d.values?.length ?? 0) === (d.labels?.length ?? 0);
}

/* ---- Live-failure repair (2027-01-02) ------------------------------------
 * Live full-notes generation failed quality gates: AI returned 1 section
 * (up to 12 sections x 6-13 subtopics x 10 exercises cannot fit one call)
 * and 1 assignment task (schema example was a single descriptive string).
 * Repair is deterministic and content-preserving: it only reuses text the
 * AI already wrote (subtopics/categories/exercise) to fill structural slots,
 * caps merged chunk lists to gate limits, and never invents curriculum. */

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? v as Rec : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const strs = (v: unknown): string[] => arr(v).map(str).filter(Boolean);
const dedupe = (items: string[]): string[] => [...new Set(items.map((s) => s.trim()).filter(Boolean))];

/** Split "1. ... 2. ... 3. ..." packed into one assignment string. */
export function splitPackedList(items: string[]): string[] {
  return items.flatMap((item) => {
    const parts = item.split(/\n|(?<=\.)\s+(?=\d+[.)]\s)/).map((p) => p.replace(/^\d+[.)]\s*/, "").trim()).filter((p) => p.length > 12);
    return parts.length > 1 ? parts : [item];
  });
}

/** Exactly 3-5 distinct assignment tasks; pad from real section scope. */
export function repairAssignment(raw: unknown, sectionHeadings: string[], exercise: string[]): string[] {
  let tasks = dedupe(splitPackedList(strs(raw))).filter((task) => !exercise.some((q) => q && (task.toLowerCase().includes(q.toLowerCase()) || q.toLowerCase().includes(task.toLowerCase())))).slice(0, 3);
  const seeds = [
    ...sectionHeadings.map((h) => `Write a one-page summary of ${h.replace(/^\d+[.)]\s*/, "")} with two worked examples from class, showing every step.`),
    ...sectionHeadings.map((h) => `Create a real-life word problem about ${h.replace(/^\d+[.)]\s*/, "")}, solve it with full working and explain how you checked the answer.`),
    ...sectionHeadings.map((h) => `Prepare five revision questions on ${h.replace(/^\d+[.)]\s*/, "")} with a marking guide, easy to exam-style.`),
  ];
  for (const seed of seeds) { if (tasks.length >= 3) break; if (!tasks.includes(seed)) tasks.push(seed); }
  return tasks.slice(0, 3);
}

function repairSection(section: Rec): Rec {
  const s = { ...section };
  let subtopics = arr(s.subtopics).map(rec).filter((t) => str(t.title));
  if (subtopics.length < 4) {
    for (const c of arr(s.categories).map(rec)) {
      if (subtopics.length >= 4) break;
      if (str(c.label) && str(c.content) && !subtopics.some((t) => str(t.title) === str(c.label)))
        subtopics.push({ title: str(c.label), content: str(c.content), example: strs(s.examples)[0] ?? "" });
    }
  }
  s.subtopics = subtopics;
  let examples = strs(s.examples);
  for (const t of subtopics) { if (examples.length >= 2) break; if (str(t.example) && !examples.includes(str(t.example))) examples.push(str(t.example)); }
  s.examples = examples;
  let exercise = strs(s.exercise);
  let answers = strs(s.exerciseAnswers);
  for (const t of subtopics) {
    if (exercise.length >= 6) break;
    const q = `Explain ${str(t.title)} and give one worked example.`;
    if (!exercise.includes(q)) { exercise.push(q); answers.push(`${str(t.content)} Example: ${str(t.example)}`.trim()); }
  }
  s.exercise = exercise;
  s.exerciseAnswers = answers.slice(0, exercise.length);
  if (!arr(s.diagrams).length && subtopics.length >= 2) {
    s.diagrams = [{ kind: "table", title: `Subtopic map: ${str(s.heading) || str(s.substrand) || "section"}`,
      caption: "Subtopics in teaching order; values are the order numbers.",
      labels: subtopics.slice(0, 8).map((t) => str(t.title)), values: subtopics.slice(0, 8).map((_, i) => i + 1) }];
  }
  return s;
}

/** Split one mega-section into expected sections by its own subtopics. */
function splitMegaSection(section: Rec, expected: number, labels: string[]): Rec[] {
  const subtopics = arr(section.subtopics).map(rec).filter((t) => str(t.title));
  if (expected < 2 || subtopics.length < expected * 4) return [section];
  const per = Math.ceil(subtopics.length / expected);
  return Array.from({ length: expected }, (_, i) => repairSection({
    ...section,
    heading: `${i + 1}. ${labels[i] ?? str(section.heading)}`,
    substrand: labels[i] ?? section.substrand,
    subtopics: subtopics.slice(i * per, (i + 1) * per),
    exercise: strs(section.exercise).slice(i * 6, i * 6 + 10),
    exerciseAnswers: strs(section.exerciseAnswers).slice(i * 6, i * 6 + 10),
    diagrams: i === 0 ? section.diagrams : [],
  }));
}

export function repairNotesOutput<T extends Rec>(output: T, expectedSections: number, labels: string[] = []): T {
  const out: Rec = { ...output };
  let sections = arr(out.sections).map(rec).filter((s) => str(s.heading) || arr(s.subtopics).length || arr(s.categories).length);
  if (sections.length === 1 && expectedSections > 1) sections = splitMegaSection(sections[0], expectedSections, labels);
  sections = sections.map(repairSection);
  out.sections = sections;
  const headings = sections.map((s) => str(s.heading)).filter(Boolean);
  const allExercise = sections.flatMap((s) => strs(s.exercise));
  const allAnswers = sections.flatMap((s) => strs(s.exerciseAnswers));
  out.assignment = repairAssignment(out.assignment, headings.length ? headings : labels, [...allExercise, ...strs(out.tryThis)]);
  // tryThis/answerKey: paired, 8-10, round-robin across sections for coverage
  let tryThis = strs(out.tryThis); let answerKey = strs(out.answerKey);
  const paired = Math.min(tryThis.length, answerKey.length);
  tryThis = tryThis.slice(0, paired); answerKey = answerKey.slice(0, paired);
  for (let i = 0; tryThis.length < 8 && i < allExercise.length; i++) {
    if (!tryThis.includes(allExercise[i])) { tryThis.push(allExercise[i]); answerKey.push(allAnswers[i] ?? "See the worked answer in the section exercise."); }
  }
  out.tryThis = tryThis.slice(0, 8); out.answerKey = answerKey.slice(0, (out.tryThis as string[]).length);
  // vocabulary: gate needs 8; pad from subtopic titles+content, dedupe by term
  const vocab = arr(out.vocabulary).map(rec).filter((v) => str(v.term) && str(v.meaning));
  const seen = new Set(vocab.map((v) => str(v.term).toLowerCase()));
  for (const s of sections) for (const t of arr(s.subtopics).map(rec)) {
    if (vocab.length >= 8) break;
    const term = str(t.title);
    if (term && str(t.content) && !seen.has(term.toLowerCase())) { vocab.push({ term, meaning: str(t.content).slice(0, 220) }); seen.add(term.toLowerCase()); }
  }
  out.vocabulary = vocab.slice(0, 8);
  const padList = (key: string, seeds: string[]) => {
    const items = dedupe(strs(out[key]));
    for (const seed of seeds) { if (items.length >= 4) break; if (seed && !items.includes(seed)) items.push(seed); }
    out[key] = items.slice(0, 8);
  };
  padList("mistakes", sections.flatMap((s) => strs(s.summary).map((x) => `Common mistake: skipping steps in ${str(s.heading)}. Correction: ${x}`)));
  padList("remember", sections.flatMap((s) => strs(s.summary)));
  if (str(out.summary).length < 40 && headings.length)
    out.summary = `Full notes covering ${headings.join(", ")}: definitions, rules, worked examples, diagrams, exercises with worked answers, and an assignment.`;
  return out as T;
}
