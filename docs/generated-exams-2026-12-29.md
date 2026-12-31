# Generated past papers / exams / CATs — 2026-12-29

Staged improvement to Schemes Teacher Desk exam generation. No push/deploy
in this tranche; parent batches one PR + one deployment per project
(Vercel daily-limit rule). Base: `schemes-notes-upload` (PR #12 state) —
diff against current production branch before upload, apply only these hunks.

## Changed/new exact repo paths (5)

- `src/lib/generated-exam.ts` (new)
- `src/lib/generated-exam.test.ts` (new)
- `src/lib/teacher-desk.ts` — exam/CAT outline now shows section shares +
  marking scheme
- `src/components/teacher-desk.tsx` — exam/CAT panel (below)
- `docs/generated-exams-2026-12-29.md` (this file)

## What it does

Structured generator (`ExamRequest` → `GeneratedExam`): kind exam/CAT,
grade, subject, strand, sub-strand, term (default Term 1 2027), duration
minutes, total marks, difficulty (easy/moderate/hard/mixed), topics spread,
question types (multiple-choice, true-false, short-answer, structured,
extended), optional school name.

- **Blueprint** (`examBlueprint`): exam = Section A objective 40%,
  B structured 40%, C extended 20%; CAT = A objective 50%, B short-answer
  50%. Question counts/marks per question are derived and **always sum
  exactly to totalMarks** (tested 5–100). Mixed difficulty spreads
  easy→moderate→hard across sections.
- **Local fallback** (`createLocalExam`): deterministic, built only from
  teacher source material — `Q:`/`A:` pairs, `Term — meaning` lines
  (→ MCQ with distractors from the teacher's own definitions), statements
  (→ explain/true-false), `Example:` lines (→ structured show-working).
  No source ⇒ complete paper scaffold with `[Teacher to complete: …]`
  placeholders. Never invents KICD codes, page numbers, official wording
  or curriculum facts.
- **Marking scheme**: every question has `answer` + `markingGuide` award
  points; `markingScheme` is derived for all questions. Learner paper
  (`examPaperMarkdown`, name/class/date header, instructions, marks per
  question, no answers) stays separate from `markingSchemeMarkdown`.
- **AI path**: `buildExamPrompt` sends the exact blueprint (sections,
  counts, types, difficulty, marks) + anti-hallucination rules;
  `validateAiExam` rejects wrong marks total, wrong question count,
  missing answer/guide, MCQ without 4 distinct options or unmatched
  answer, duplicate questions, invented curriculum references, and
  factual papers returned with no teacher source and no placeholders.
  Caller falls back to `createLocalExam` on `!ok` — generation never
  ends empty.
- **Exports**: `examToMarkdown` (editable preview: paper, break, marking
  scheme), `examToWordHtml` (Word .doc, page break before marking
  scheme), `editedMarkdownToWordHtml` (Word from the teacher's **edited**
  preview, so edits are carried — fixing the notes Word caveat pattern),
  `examExportData` (fileName/meta/blocks/markdown/paper/marking/wordHtml
  for the existing PDF renderer/print).

## Teacher Desk UI

Exam paper / CAT kinds get: sub-strand, term, total marks, minutes,
difficulty select, blueprint summary lines, source-material paste,
Generate, editable preview textarea (paper + marking scheme), Word (.doc)
from edited text, Print/PDF. Save-to-library and outline download use the
edited exam text when present.

## Server wiring (documented hunk, `ai.server.ts` not in snapshot)

Mirror the notes integration: for kind `exam`/`cat`, build `ExamRequest`
from the Brief (grade/subject/strand/subStrand/term, totalMarks/duration
if present else 50/90 exam, 20/30 CAT, sourceMaterial from
teacherGuidance+schemeExcerpt+textbooks, topics from selectedTopics),
prompt with `buildExamPrompt`, parse JSON, `validateAiExam`; on `ok`
return existing draft shape plus `title`/`markdown=examToMarkdown(exam)`;
on `!ok` or provider failure fall back to
`examToMarkdown(createLocalExam(req))`. Other kinds unchanged.

## Honest limits

- Local paper without teacher source is a complete scaffold, not a
  finished factual paper — placeholders must be completed and checked
  against the current KICD design; labelled in the document itself.
- True/false local items quote a teacher statement as true; teacher must
  check. MCQ distractors come from the teacher's own definitions (or
  placeholders) — teacher should review plausibility.
- Word export is Word-openable HTML (.doc); PDF via print/existing
  renderer from `examExportData`.
- Full files may lag current production branch — diff before upload.
  No full tsc/build in staging (node --test executes TS); CI must verify.
