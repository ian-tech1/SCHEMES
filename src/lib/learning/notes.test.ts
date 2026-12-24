import assert from "node:assert/strict";
import { test } from "node:test";
import { BOOKS } from "./catalog.ts";
import {
  CHAPTER_TEMPLATE, buildNotesAiPrompt, generateStructuredNotes, notesForBook,
  parseNotesAiResponse, renderNotesMarkdown, validateStructuredNotes,
} from "./notes.ts";

const req = { grade: 7 as const, subject: "Mathematics", strand: "Numbers", topic: "Fractions of a quantity" };

test("scaffold notes follow the chapter template and invent no facts", () => {
  const n = generateStructuredNotes(req);
  assert.equal(n.id, "g7-mathematics-fractions-of-a-quantity");
  assert.equal(n.scaffoldOnly, true);
  assert.deepEqual(n.sections.map((s) => s.id), CHAPTER_TEMPLATE.map((s) => s.id));
  assert.ok(n.sections.find((s) => s.id === "explain")!.content[0].startsWith("[To complete]"));
  assert.ok(n.learningOutcomes.length >= 3 && n.checkYourself.length >= 2);
  assert.deepEqual(validateStructuredNotes(n), []);
});

test("source text is structured: key points, glossary, summary extracted", () => {
  const n = generateStructuredNotes({
    ...req,
    sourceText: [
      "A fraction is a part of a whole quantity.",
      "- Divide the quantity by the denominator first.",
      "- Multiply the result by the numerator.",
      "The denominator is the number below the line. It shows into how many equal parts the whole is divided.",
    ].join("\n"),
  });
  assert.equal(n.scaffoldOnly, false);
  assert.ok(n.keyPoints.some((p) => p.includes("denominator first")));
  assert.ok(n.glossary.some((g) => g.term === "A fraction"));
  assert.ok(n.checkYourself.some((q) => q.prompt.includes("denominator")));
  assert.ok(n.summary.length >= 1);
  assert.deepEqual(validateStructuredNotes(n), []);
});

test("AI prompt carries curriculum context, 5E schema and originality rule", () => {
  const p = buildNotesAiPrompt({ ...req, language: "bilingual", sourceText: "Teacher notes here." });
  assert.match(p.system, /Kenyan CBE/);
  assert.match(p.system, /Never copy textbook/);
  assert.match(p.user, /Grade|Mathematics/);
  assert.match(p.user, /"workedExample"/);
  assert.match(p.user, /Teacher notes here\./);
  for (const s of CHAPTER_TEMPLATE) assert.match(p.user, new RegExp(`"id": "${s.id}"`));
});

test("AI reply parses (fenced or raw) and invalid replies are rejected", () => {
  const good = generateStructuredNotes({ ...req, sourceText: "A fraction is a part of a whole. Divide first, then multiply." });
  const parsed = parseNotesAiResponse("```json\n" + JSON.stringify(good) + "\n```", req);
  assert.equal(parsed.scaffoldOnly, false);
  assert.equal(parsed.grade, 7);
  assert.throws(() => parseNotesAiResponse("not json", req), /not valid JSON/);
  assert.throws(() => parseNotesAiResponse(JSON.stringify({ title: "x" }), req), /failed validation/);
});

test("markdown render is printable and flags scaffolds", () => {
  const md = renderNotesMarkdown(generateStructuredNotes(req));
  assert.match(md, /^# Fractions of a quantity/);
  assert.match(md, /## Learning outcomes/);
  assert.match(md, /## Check yourself/);
  assert.match(md, /Scaffold only/);
});

test("notesForBook uses catalogue grade/subject; bad requests throw", () => {
  const book = BOOKS.find((b) => b.grade === 10 && b.subject === "Biology")!;
  const n = notesForBook(book, "Living Things", "Photosynthesis");
  assert.equal(n.grade, 10); assert.equal(n.subject, "Biology");
  assert.throws(() => generateStructuredNotes({ ...req, topic: " " }), /subject, strand and topic/);
});
