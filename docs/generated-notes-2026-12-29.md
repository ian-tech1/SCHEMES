# Generated notes improvement (2026-12-29) — staged, no push

Base: `schemes-ai-wired-upload`. One batched PR + one deployment per project
(Ian's Vercel daily-limit rule). Diff full files vs current production branch
before upload — staged snapshots lag main.

## Changed / new exact repo paths
- `src/lib/generated-notes.ts` (new) — structured CBC notes:
  objectives, key vocabulary, sections (key points + worked examples),
  activities, assessment with answer guides, homework, summary.
  Grade/subject/strand/sub-strand/term (default Term 1 2027).
  - `createLocalNotes` rich deterministic local fallback: builds only from
    teacher-supplied source material/key terms; missing facts become
    `[Teacher to complete: …]` placeholders, never invented curriculum.
  - `buildNotesPrompt` AI prompt: JSON shape + hard rule — no invented KICD
    codes, page numbers, official wording or facts outside teacher source.
  - `validateAiNotes` rejects missing structure and hallucinated-curriculum
    markers; caller falls back to `createLocalNotes` (never empty).
  - `notesToMarkdown` editable preview/download, `notesToWordHtml` Word
    (.doc) export, `notesExportData` structured blocks + filename for the
    existing PDF renderer/print view.
- `src/lib/generated-notes.test.ts` (new) — local determinism/placeholders,
  source-verbatim, AI validation accept/reject, prompt + export escaping.
- `src/lib/teacher-desk.ts` — notes outline now lists all structured parts.
- `src/components/teacher-desk.tsx` — when kind = Lesson notes: sub-strand
  input, paste source material, Generate notes, editable preview textarea,
  Word (.doc) download, Print/PDF; Save-to-library and outline download use
  the edited notes text.

## Wiring hunk for server AI path (file not in snapshot)
In `src/lib/ai.server.ts` / notes generation: build prompt with
`buildNotesPrompt(req)`, parse provider JSON, `validateAiNotes(raw, req)`;
on `!ok` use `createLocalNotes(req)` and label output for teacher review.
Existing server `normalizeNotes` checks (vocabulary/practice/answer-key
counts) stay as the second gate.

## Honest limits
Local notes without teacher source are a complete scaffold, not finished
factual notes — placeholders must be completed and checked against the
current KICD design. Word export is Word-openable HTML (.doc), PDF via
print/existing renderer using `notesExportData` blocks.
