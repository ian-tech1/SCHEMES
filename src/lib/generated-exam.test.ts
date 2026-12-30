import assert from "node:assert/strict";
import test from "node:test";
import {
  buildExamPrompt, createLocalExam, editedMarkdownToWordHtml, examBlueprint,
  examExportData, examPaperMarkdown, examToMarkdown, examToWordHtml,
  markingSchemeMarkdown, validateAiExam,
} from "./generated-exam.ts";

const req = { grade: 7, subject: "Mathematics", strand: "Algebra", subStrand: "Linear equations" };
const source = [
  "Variable — a letter that stands for an unknown number.",
  "Coefficient — the number multiplying a variable.",
  "Constant — a fixed value that does not change.",
  "Equation — a statement that two expressions are equal.",
  "A linear equation has the highest power of the variable equal to one.",
  "To solve an equation, keep it balanced by doing the same operation on both sides.",
  "Example: x + 3 = 7, subtract 3 from both sides, so x = 4.",
  "Q: Solve 2x = 10",
  "A: Divide both sides by 2, so x = 5.",
  "Checking by substitution confirms whether a solution is correct.",
].join("\n");

test("blueprint marks always sum exactly to total, exam and CAT", () => {
  for (const totalMarks of [10, 20, 30, 50, 70, 100]) {
    const bp = examBlueprint({ ...req, totalMarks });
    assert.equal(bp.reduce((n, s) => n + s.marks, 0), totalMarks);
    assert.equal(bp.flatMap((s) => s.specs).reduce((n, q) => n + q.marks, 0), totalMarks);
    assert.equal(bp.length, 3);
  }
  for (const totalMarks of [5, 15, 20, 40]) {
    const bp = examBlueprint({ ...req, kind: "cat", totalMarks });
    assert.equal(bp.reduce((n, s) => n + s.marks, 0), totalMarks);
    assert.equal(bp.length, 2);
  }
});

test("local fallback: complete paper + marking scheme, honest placeholders, deterministic", () => {
  const a = createLocalExam(req);
  assert.deepEqual(a, createLocalExam(req));
  assert.equal(a.totalMarks, 50);
  assert.equal(a.durationMinutes, 90);
  assert.equal(a.sections.length, 3);
  const questions = a.sections.flatMap((s) => s.questions);
  assert.equal(questions.reduce((n, q) => n + q.marks, 0), 50);
  assert.deepEqual(questions.map((q) => q.number), questions.map((_, i) => i + 1));
  assert.ok(questions.every((q) => q.answer && q.markingGuide.length >= 1));
  assert.equal(a.markingScheme.length, questions.length);
  assert.equal(a.needsTeacherCompletion, true);
  assert.match(examToMarkdown(a), /\[Teacher to complete:/);
  assert.doesNotMatch(examToMarkdown(a), /page \d+|KICD code/i);
  // Learner paper carries no answers; marking scheme is separate.
  assert.doesNotMatch(examPaperMarkdown(a), /Answer:/);
  assert.match(markingSchemeMarkdown(a), /## Question 1/);
  assert.match(examPaperMarkdown(a), /Name: _+ {2}Class:/);
});

test("local exam builds questions/answers from teacher source verbatim", () => {
  const e = createLocalExam({ ...req, sourceMaterial: source, totalMarks: 30, durationMinutes: 60 });
  assert.equal(e.totalMarks, 30);
  assert.equal(e.durationMinutes, 60);
  const questions = e.sections.flatMap((s) => s.questions);
  const mcq = questions.find((q) => q.type === "multiple-choice");
  assert.ok(mcq?.options?.length === 4);
  assert.ok(mcq.options.some((o) => o.includes("unknown number") || o.includes("multiplying")));
  assert.match(mcq.answer, /^[A-D]\. /);
  assert.ok(questions.some((q) => q.prompt.includes("Solve 2x = 10") && q.answer.includes("x = 5")));
  assert.ok(questions.some((q) => q.type === "extended" && q.marks >= 3));
  assert.ok(questions.some((q) => q.difficulty === "hard"));
  assert.ok(questions.some((q) => q.difficulty === "easy"));
});

test("AI validation accepts blueprint-exact paper, rejects bad papers", () => {
  const local = createLocalExam({ ...req, sourceMaterial: source });
  const good = {
    sections: local.sections.map((s) => ({
      title: s.title, instructions: s.instructions,
      questions: s.questions.map((q) => ({
        type: q.type, difficulty: q.difficulty, marks: q.marks,
        prompt: q.prompt.includes("[Teacher") ? `Question on ${q.number}: explain linear equations.` : q.prompt,
        options: q.options, answer: q.answer, markingGuide: q.markingGuide,
      })),
    })),
  };
  const ok = validateAiExam(good, { ...req, sourceMaterial: source });
  assert.equal(ok.ok, true, ok.errors.join("; "));
  assert.equal(ok.exam?.source, "ai");
  assert.equal(ok.exam?.totalMarks, 50);

  const wrongMarks = structuredClone(good);
  wrongMarks.sections[0].questions[0].marks += 5;
  assert.equal(validateAiExam(wrongMarks, { ...req, sourceMaterial: source }).ok, false);

  const hallucinated = structuredClone(good);
  hallucinated.sections[0].questions[0].prompt = "Per KICD code 7.2.1 page 42, officially approved by KICD: solve x.";
  assert.equal(validateAiExam(hallucinated, { ...req, sourceMaterial: source }).ok, false);

  const duplicate = structuredClone(good);
  duplicate.sections[1].questions[0].prompt = duplicate.sections[0].questions[0].prompt;
  assert.equal(validateAiExam(duplicate, { ...req, sourceMaterial: source }).ok, false);

  const noGuide = structuredClone(good);
  noGuide.sections[0].questions[0].markingGuide = [];
  assert.equal(validateAiExam(noGuide, { ...req, sourceMaterial: source }).ok, false);

  // No teacher source + factual AI paper with no placeholders = rejected.
  assert.equal(validateAiExam(good, req).ok, false);
  assert.equal(validateAiExam(null, req).ok, false);
});

test("prompt carries blueprint + anti-hallucination; exports Word/PDF ready, edits carried", () => {
  const prompt = buildExamPrompt({ ...req, sourceMaterial: "Teacher text.", totalMarks: 40 });
  assert.match(prompt, /Do not invent KICD codes, page numbers/);
  assert.match(prompt, /Section A: Objective questions \(16 marks\)/);
  assert.match(prompt, /total 40 marks/);
  const e = createLocalExam({ ...req, sourceMaterial: source });
  const data = examExportData(e);
  assert.equal(data.fileName, "grade7-mathematics-linear-equations-exam");
  assert.ok(data.blocks.some((b) => b.heading === "Marking scheme"));
  assert.match(examToWordHtml(e), /page-break-before:always/);
  assert.doesNotMatch(examToWordHtml({ ...e, title: "<script>" }), /<script>/);
  const edited = editedMarkdownToWordHtml("# My Paper\n\n1. Edited question <b>here</b>", "My Paper");
  assert.match(edited, /Edited question &lt;b&gt;here&lt;\/b&gt;/);
  assert.match(edited, /<h1>My Paper<\/h1>/);
});
