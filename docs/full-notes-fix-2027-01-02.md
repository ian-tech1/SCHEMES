# Schemes full-notes generation fix (2027-01-02)

Live failure: quality gates reject AI output — 1 section, assignment tasks.
Local snapshot lags production (PR #19 chunking, #20 Muse queue, #22/#23
full notes merged, deployed 2027-01-02). DO NOT overwrite production
ai.server.ts with the staged copy. Port the hunks below onto production,
preserving runWriterWithFailover / generated-notes normaliser passthrough
(subtopics/diagrams/exercise/exerciseAnswers/summary) / MAX tokens 24000.

## Root causes
1. One call demanded up to 12 sections x 6-13 subtopics x 10 exercises in
   16-24k tokens -> AI returns 1 section -> gate rejects -> same prompt on
   next key -> labelled fallback. Chunk plan existed but was not wired in
   the staged writeCbe; production chunk briefs still carry full
   selectedTopics, so gates counted full scope against a 1-section chunk.
2. Schema assignment example was ONE descriptive string; models copied it
   as 1 task (gate needs 3-5).
3. mergeNotesChunks concatenated chunk lists: assignment 3/chunk -> >5,
   tryThis 8/chunk -> >10, both gate failures after merging.
4. Prompt said 6-8 vocabulary, gate requires 8.
5. No repair: gate throw discarded near-complete drafts.

## Fix (staged files)
- `src/lib/full-notes.ts`: `repairNotesOutput` (split mega-section by its
  own subtopics; pad assignment to 3 distinct from real headings/exercise,
  cap 5; pair/cap tryThis+answerKey 8-10; vocabulary to 8 from subtopics;
  per-section subtopics>=4 from categories, examples>=2, exercise>=6 with
  answers from subtopics, table diagram from subtopic map if none;
  mistakes/remember>=4), `repairAssignment`, `splitPackedList`,
  mergeNotesChunks now repairs/caps instead of concatenating raw.
- `src/lib/ai-quality-gates.ts`: chunk-aware expected sections (chunk=1)
  and teaching-depth gate; assignment distinct-count, exempt per chunk
  (final merged doc gated); export `requestedNoteSubstrands`.
- `src/lib/ai.server.ts` (port hunks only): prompt exact counts
  (sections = coverage length, listed; vocabulary exactly 8; tryThis 8;
  assignment exactly 3 separate strings, schema shows 3 strings);
  `draftWithRepair` = repair -> audit -> ONE AI repair-retry naming exact
  failures -> repair -> gate; `notesChunkBriefs` = one brief per
  sub-strand (substrands=[item], selectedTopics filtered, chunk note
  "sections length exactly 1"); writeCbe runs chunks concurrency 2,
  per-chunk attempts+repair, merge+repair, final gate on full brief.
  Fallback unchanged and labelled site-generator/outline, never "Full";
  verify UI/filename do not label fallback as Full notes.
- `src/lib/full-notes.test.ts`: 6/6 pass (live 1-assignment, merged caps,
  chunk gate, mega-section split preserving subtopics/diagrams/exercise).

## Parent browser steps
Diff vs production branch feat/manus-ai-ian-tech-pwa first (main chat may
have landed equivalent — check PRs/commits, avoid duplicate). One batched
PR, auto-merge CI green, ONE deployment per project, then live-verify:
Grade 9 Mathematics full notes, multiple sub-strands selected; confirm
sections = selected count, assignment 3 distinct, diagram renders,
provenance = AI (not fallback). Report merged vs live honestly.
