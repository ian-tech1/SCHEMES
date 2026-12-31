import assert from "node:assert/strict";
import { test } from "node:test";
import { auditAiDocument } from "./ai-quality-gates.ts";
import type { Brief } from "./ai.server.ts";

function brief(overrides: Partial<Brief>): Brief {
  return {
    kind: "notes", levelLabel: "Junior School", grade: "Grade 9", subject: "Mathematics",
    strand: "Numbers", substrand: "Fractions", substrands: [], term: "Term 1", year: 2026,
    weekFrom: 1, weekTo: 1, lessonsPerWeek: 1, pathway: "", startFrom: "", endAt: "",
    stream: "", schoolName: "Example School", depth: "summary", textbooks: "",
    assessmentMethods: [], lessonMinutes: 40, ...overrides,
  } as Brief;
}

const shortNotes = {
  summary: "Learners identify a main idea and use details as evidence in a short passage.",
  vocabulary: [
    { term: "idea", meaning: "a thought or message" },
    { term: "detail", meaning: "a supporting fact" },
    { term: "passage", meaning: "a short piece of writing" },
    { term: "infer", meaning: "work out meaning from clues" },
  ],
  sections: [
    { heading: "Identify the idea", paragraphs: ["Read the whole passage.", "Ask what most sentences explain."], examples: ["A passage about a seed's growth has plant growth as its main idea."] },
    { heading: "Use details", paragraphs: ["Details support the central idea.", "Explain how a sentence connects to the main idea."], examples: ["A sentence about roots taking in water is a supporting detail."] },
  ],
  tryThis: ["Name the main idea.", "Find one supporting detail.", "Explain an inference."],
  answerKey: ["The central point.", "A relevant sentence from the passage.", "A reasonable inference linked to a clue."],
  remember: ["Read the whole text.", "Look for supporting facts.", "Explain your thinking."],
};

test("nine quality gates accept a complete summary resource", () => {
  const audit = auditAiDocument(brief({}), shortNotes);
  assert.equal(audit.gates.length, 9);
  assert.equal(audit.passed, true, audit.gates.filter((gate) => !gate.passed).map((gate) => `${gate.name}: ${gate.detail}`).join("; "));
});

test("full-note gate rejects outlines and incomplete answers", () => {
  const audit = auditAiDocument(brief({ depth: "full" }), shortNotes);
  assert.equal(audit.passed, false);
  assert.equal(audit.gates.find((gate) => gate.name === "Document completeness")?.passed, false);
  assert.match(audit.gates.find((gate) => gate.name === "Document completeness")?.detail ?? "", /separate assignment tasks/i);
  assert.equal(audit.gates.find((gate) => gate.name === "Teaching depth")?.passed, true, "the selected sub-strand is represented even though its teaching content is incomplete");
  assert.equal(audit.gates.find((gate) => gate.name === "Worked practice and answer key")?.passed, false);
});

test("full-note gate accepts textbook-depth subtopic coverage with worked examples and complete keys", () => {
  const categories = [
    { label: "Learning outcomes", content: "Learners compare and calculate equivalent fractions." },
    { label: "Prerequisite", content: "Recall numerator, denominator, multiplication facts and equivalent fractions." },
    { label: "Definitions", content: "Equivalent fractions name the same part of a whole." },
    { label: "Why the method works", content: "Multiplying numerator and denominator by the same non-zero value preserves the ratio." },
    { label: "Rules and steps", content: "Find a common denominator, convert both fractions, then add numerators." },
    { label: "Representations", content: "Draw two equal-length bars divided into eighths to compare the parts." },
    { label: "Applications", content: "A market trader combines measured quantities of flour." },
    { label: "Common errors", content: "Do not add denominators; explain why their common unit must be retained." },
    { label: "Guided practice", content: "Model one problem, then let pairs solve a similar one and compare steps." },
    { label: "Formula and rule summary", content: "For equal denominators, add numerators and retain the denominator." },
  ];
  const answer = (index: number, context: string) => `Step 1: Rewrite ${context} ${index + 1} with denominator 8. Step 2: Add numerators for ${context} ${index + 1}. Answer: ${index + 2}/8. Check: simplify ${context} result ${index + 1} and compare with its original fractions.`;
  const value = {
    summary: "Equivalent fractions represent the same amount using different numerator and denominator pairs.",
    prerequisite: "Learners can identify numerator and denominator and recall multiplication facts.",
    vocabulary: Array.from({ length: 8 }, (_, index) => ({ term: `term ${index + 1}`, meaning: `A clear mathematical definition number ${index + 1}.` })),
    sections: [{ heading: "Adding fractions", categories, paragraphs: [], subtopics: categories.map((c, index) => ({ title: c.label, explanation: "For " + c.label + ", work through fraction scenario " + (index + 1) + " and justify each conversion before simplifying the final sum.", examples: ["Check " + c.label + " with denominator " + (index + 3) + " and explain why the value stays equivalent."] })), diagrams: [{ kind: "bar" as const, title: "Equivalent fraction bars", labels: ["1/2", "2/4"], values: [1, 2] }], exercise: Array.from({ length: 10 }, (_, index) => answer(index, "section practice question")), exerciseAnswers: Array.from({ length: 10 }, (_, index) => answer(index, "section practice answer")), examples: Array.from({ length: 4 }, (_, index) => answer(index, "worked example")) }],
    tryThis: Array.from({ length: 12 }, (_, index) => `Add the fraction pair in practice item ${index + 1}.`),
    answerKey: Array.from({ length: 12 }, (_, index) => answer(index, "exercise item")),
    assignment: ["Compare two fractions with a diagram.", "Create a market quantity addition problem.", "Explain why denominators are not added."],
    mistakes: ["Adding denominators; use a common unit.", "Skipping conversion; convert before adding.", "Ignoring simplification; reduce the result.", "Dropping units; state the whole being divided."],
    remember: ["Find a common denominator.", "Convert each numerator.", "Add numerators only.", "Check the result.", "Simplify where possible."],
    mixedRevisionTest: Array.from({ length: 6 }, (_, index) => ({ question: `Revision item ${index + 1}`, answer: `Worked response ${index + 1}`, marking: `Award one mark for method in revision item ${index + 1} and one for its result.` })),
  };
  const audit = auditAiDocument(brief({ depth: "full" }), value);
  assert.equal(audit.passed, true, audit.gates.filter((gate) => !gate.passed).map((gate) => `${gate.name}: ${gate.detail}`).join("; "));
});

test("KJSEA-format practice is checked for the 2026 paper layout and 100 marks, not official status", () => {
  const sectionB = [4, 4, 4, 4, 4, 4, 3, 3, 5, 5, 5, 4, 4, 4, 4, 4, 4, 3, 4, 4];
  const questions = [
    ...Array.from({ length: 20 }, (_, index) => ({ number: index + 1, type: "mcq", marks: 1, prompt: `Choose the correct answer for item ${index + 1}.`, options: ["A", "B", "C", "D"], answer: "A", marking: "One mark for A." })),
    ...sectionB.map((marks, index) => ({ number: index + 21, type: "structured", marks, prompt: `Task item ${index + 21}.\n(a) State the first step. (2 marks)\n(b) Complete the working. (${marks - 2} marks)`, answer: "A complete worked solution.", marking: "Award marks for method and answer." })),
  ];
  const audit = auditAiDocument(brief({ kind: "revision", assessmentMode: "kjsea-format", questionCount: 40 }), { instructions: "Generated practice, not an official KNEC paper.", questions });
  assert.equal(audit.passed, true, audit.gates.filter((gate) => !gate.passed).map((gate) => `${gate.name}: ${gate.detail}`).join("; "));
});

test("quality gates reject invented official approval and unfinished templates", () => {
  const bad = { ...shortNotes, answerKey: ["A", "B", "C"], summary: "This is an official KNEC paper. Insert answer here." };
  const audit = auditAiDocument(brief({}), bad);
  assert.equal(audit.gates.find((gate) => gate.name === "Official-source honesty")?.passed, false);
  assert.equal(audit.gates.find((gate) => gate.name === "No template placeholders or filler")?.passed, false);
});

test("truthful non-official disclaimers pass while positive approval claims remain blocked", () => {
  const negative = auditAiDocument(brief({}), { ...shortNotes, notice: "This is not officially approved or issued by KICD or KNEC." });
  assert.equal(negative.gates.find((gate) => gate.name === "Official-source honesty")?.passed, true);

  const positive = auditAiDocument(brief({}), { ...shortNotes, notice: "This resource was officially approved by KICD." });
  assert.equal(positive.gates.find((gate) => gate.name === "Official-source honesty")?.passed, false);
});
