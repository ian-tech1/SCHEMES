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
export function mergeNotesChunks<T extends { sections?: unknown[]; tryThis?: string[]; answerKey?: string[]; assignment?: string[]; vocabulary?: unknown[]; mistakes?: string[]; remember?: string[] }>(chunks: T[]): T {
  const [first, ...rest] = chunks;
  const merged = { ...first } as T;
  for (const c of rest) {
    merged.sections = [...(merged.sections ?? []), ...(c.sections ?? [])];
    merged.tryThis = [...(merged.tryThis ?? []), ...(c.tryThis ?? [])];
    merged.answerKey = [...(merged.answerKey ?? []), ...(c.answerKey ?? [])];
    merged.assignment = [...(merged.assignment ?? []), ...(c.assignment ?? [])];
    merged.vocabulary = [...(merged.vocabulary ?? []), ...(c.vocabulary ?? [])];
    merged.mistakes = [...(merged.mistakes ?? []), ...(c.mistakes ?? [])];
    merged.remember = [...(merged.remember ?? []), ...(c.remember ?? [])];
  }
  return merged;
}
export function isValidDiagram(d: DiagramSpec): boolean {
  if (!d?.title) return false;
  if (d.kind === "shape") return Boolean(d.shape);
  return (d.labels?.length ?? 0) >= 2 && (d.values?.length ?? 0) === (d.labels?.length ?? 0);
}
