import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidDiagram, mergeNotesChunks, planFullNotesChunks } from "./full-notes.ts";
test("chunk per sub-strand, merge keeps all", () => {
  assert.equal(planFullNotesChunks(["A", "B", "C"]).length, 3);
  const m = mergeNotesChunks([
    { sections: [{ heading: "1. A" }], tryThis: ["q1"], answerKey: ["a1"] },
    { sections: [{ heading: "2. B" }], tryThis: ["q2"], answerKey: ["a2"] },
  ]);
  assert.equal((m.sections as unknown[]).length, 2);
  assert.deepEqual((m.tryThis as string[]).slice(0, 2), ["q1", "q2"]);
});
test("diagram validation", () => {
  assert.equal(isValidDiagram({ kind: "bar", title: "Marks", labels: ["A", "B"], values: [3, 5] }), true);
  assert.equal(isValidDiagram({ kind: "bar", title: "x", labels: ["A"], values: [3, 5] }), false);
  assert.equal(isValidDiagram({ kind: "shape", title: "Tri", shape: "triangle" }), true);
});

import { repairAssignment, repairNotesOutput } from "./full-notes.ts";
import { auditAiDocument } from "./ai-quality-gates.ts";

const section = (n: number) => ({
  heading: `${n}. Topic ${n}`, substrand: `Topic ${n}`,
  categories: [1,2,3,4].map((i) => ({ label: `Block ${i}`, content: `Teaching content ${n}.${i} explained fully.` })),
  subtopics: [1,2,3,4,5,6].map((i) => ({ title: `Sub ${n}.${i}`, content: `Rule ${n}.${i} stated and explained.`, example: `Step 1: work ${n}.${i}. Answer: ${n+i}` })),
  diagrams: [{ kind: "bar", title: `Chart ${n}`, labels: ["A","B"], values: [2,3] }],
  exercise: Array.from({length:10},(_,i)=>`Q${n}.${i+1} calculate with working`),
  exerciseAnswers: Array.from({length:10},(_,i)=>`Step 1: solve. Answer: ${i+1}`),
  examples: ["Step 1: \\frac{3}{4} of 24. Answer: 18", "Step 1: add. Answer: 5"],
  summary: [`Remember topic ${n} rule.`],
});
const brief = (over: object = {}) => ({
  kind: "notes", depth: "full", grade: "Grade 9", subject: "Mathematics", strand: "Numbers",
  substrand: "Integers", substrands: ["Integers","Fractions"], selectedTopics: [], chunk: undefined, ...over,
}) as never;
const doc = (sections: unknown[]) => ({
  summary: "Full notes summary that is long enough to pass the forty character gate easily.",
  vocabulary: Array.from({length:8},(_,i)=>({term:`Term ${i}`,meaning:`Meaning ${i}`})),
  sections, tryThis: Array.from({length:8},(_,i)=>`Practice ${i+1}`),
  answerKey: Array.from({length:8},(_,i)=>`Answer ${i+1}`),
  assignment: ["Task one distinct", "Task two distinct", "Task three distinct"],
  mistakes: ["m1","m2","m3","m4"], remember: ["r1","r2","r3","r4"],
});

test("live failure: 1 assignment string repaired to 3 distinct", () => {
  assert.equal(repairAssignment(["Three to five original follow-up tasks"], ["1. Integers"], []).length, 3);
  const fixed = repairNotesOutput({ ...doc([section(1), section(2)]), assignment: ["only one task"] }, 2);
  assert.equal((fixed.assignment as string[]).length, 3);
  assert.equal(auditAiDocument(brief(), fixed).passed, true);
});
test("merged chunks: assignment/tryThis capped to gate limits", () => {
  const chunk = (n: number) => ({ ...doc([section(n)]), assignment: [`A${n}1`,`A${n}2`,`A${n}3`] });
  const merged = mergeNotesChunks([chunk(1), chunk(2), chunk(3)]);
  assert.equal((merged.sections as unknown[]).length, 3);
  assert.ok((merged.assignment as string[]).length >= 3 && (merged.assignment as string[]).length <= 5);
  assert.ok((merged.tryThis as string[]).length <= 10);
  assert.equal((merged.tryThis as string[]).length, (merged.answerKey as string[]).length);
});
test("chunk gate: 1-section chunk passes, full doc still needs all sections", () => {
  const chunkBrief = brief({ chunk: { part: 1, of: 2, fromNumber: 1, note: "" } });
  assert.equal(auditAiDocument(chunkBrief, doc([section(1)])).passed, true);
  assert.equal(auditAiDocument(brief(), doc([section(1)])).passed, false);
});
test("mega-section split by subtopics; subtopics/diagrams/exercise preserved", () => {
  const mega = { ...section(1), subtopics: Array.from({length:12},(_,i)=>({title:`Sub ${i+1}`,content:`Rule ${i+1} explained.`,example:`Step 1: x. Answer: ${i}`})),
    exercise: Array.from({length:12},(_,i)=>`Q${i+1}`), exerciseAnswers: Array.from({length:12},(_,i)=>`A${i+1}`) };
  const fixed = repairNotesOutput(doc([mega]), 2, ["Integers","Fractions"]);
  assert.equal((fixed.sections as unknown[]).length, 2);
  for (const s of fixed.sections as Record<string, unknown>[]) {
    assert.ok((s.subtopics as unknown[]).length >= 4);
    assert.ok((s.diagrams as unknown[]).length >= 1);
    assert.ok((s.exercise as unknown[]).length >= 6);
  }
});
