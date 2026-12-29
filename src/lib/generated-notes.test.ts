import assert from "node:assert/strict";
import test from "node:test";
import { buildNotesPrompt, createLocalNotes, notesExportData, notesToMarkdown, notesToWordHtml, validateAiNotes } from "./generated-notes.ts";

const req = { grade: 7, subject: "Mathematics", strand: "Algebra", subStrand: "Linear equations" };

test("local fallback: complete structure, honest placeholders, deterministic", () => {
  const a = createLocalNotes(req);
  assert.deepEqual(a, createLocalNotes(req));
  assert.equal(a.objectives.length, 3);
  assert.ok(a.sections[0].keyPoints.length >= 3 && a.sections[0].examples.length >= 1);
  assert.ok(a.activities.length >= 3 && a.assessment.length >= 3 && a.homework.length >= 2);
  assert.equal(a.needsTeacherCompletion, true);
  assert.match(notesToMarkdown(a), /\[Teacher to complete:/);
  assert.doesNotMatch(notesToMarkdown(a), /page \d+|KICD code/i);
});

test("local notes use teacher source verbatim, no invented facts", () => {
  const source = [
    "Variable — a letter that stands for an unknown number.",
    "A linear equation has the highest power of the variable equal to one.",
    "To solve, keep the equation balanced by doing the same operation on both sides.",
    "Example: x + 3 = 7, subtract 3 from both sides, so x = 4.",
    "Check the answer by substituting it back into the original equation.",
  ].join("\n");
  const n = createLocalNotes({ ...req, sourceMaterial: source });
  assert.equal(n.keyVocabulary[0].term, "Variable");
  assert.ok(n.sections[0].keyPoints.some((p) => p.includes("highest power")));
  assert.ok(n.sections[0].examples.some((e) => e.includes("x + 3 = 7")));
  const md = notesToMarkdown(n);
  for (const h of ["## Learning objectives", "## Key vocabulary", "## Activities", "## Assessment", "## Homework", "## Summary"])
    assert.ok(md.includes(h), h);
});

test("AI validation accepts structured notes, rejects hallucinated curriculum", () => {
  const good = {
    objectives: ["By the end of the lesson, the learner should be able to solve linear equations.", "By the end of the lesson, the learner should be able to check solutions.", "By the end of the lesson, the learner should be able to form equations from word problems."],
    keyVocabulary: [{ term: "Variable", meaning: "A letter for an unknown number." }],
    sections: [
      { heading: "Meaning", keyPoints: ["Highest power is one."], examples: ["x + 3 = 7"] },
      { heading: "Solving", keyPoints: ["Keep both sides balanced."], examples: ["2x = 10, so x = 5"] },
    ],
    activities: ["Pair work"],
    assessment: [
      { question: "Solve x + 5 = 9", answerGuide: "x = 4" },
      { question: "Solve 3x = 12", answerGuide: "x = 4" },
      { question: "Form an equation", answerGuide: "Accept valid equation" },
    ],
    homework: ["Revise key points"], summary: ["Balance both sides."],
  };
  const ok = validateAiNotes(good, req);
  assert.equal(ok.ok, true); assert.equal(ok.notes?.source, "ai");
  const bad = validateAiNotes({ ...good, summary: ["See KICD code 7.2.1, page 42, officially approved by KICD."] }, req);
  assert.equal(bad.ok, false);
  assert.equal(validateAiNotes({ objectives: [] }, req).ok, false);
  assert.equal(validateAiNotes(null, req).ok, false);
});

test("prompt forbids invented curriculum; export data PDF/Word ready", () => {
  const prompt = buildNotesPrompt({ ...req, sourceMaterial: "Teacher text." });
  assert.match(prompt, /Do not invent KICD codes, page numbers/);
  assert.match(prompt, /Teacher source material:/);
  const data = notesExportData(createLocalNotes(req));
  assert.equal(data.fileName, "grade7-mathematics-linear-equations-notes");
  assert.ok(data.blocks.some((b) => b.heading === "Assessment"));
  assert.match(notesToWordHtml(createLocalNotes(req)), /<h2>Homework<\/h2>/);
  assert.doesNotMatch(notesToWordHtml({ ...createLocalNotes(req), title: "<script>" }), /<script>/);
});
