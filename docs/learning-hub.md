# Learning Hub (Keybaki-inspired features for IAN TECH Schemes)

Original implementation from public feature research (`keybaki-scrape.md`).
No third-party book/question content copied; seed CEA questions are original.

## Added routes
- `/learn` Digital Library: Grades 7–11 catalogue (65-book shape), grade/search,
  free subjects (G7–9 English+Social Studies, G10–11 English+Computer Studies),
  offline bookmarks (localStorage).
- `/cea` Adaptive CEA: grade/subject builder, levels 1–8 adapting per answer,
  score + three weakest strands + revisit-in-library link.
- `/labs` IAN TECH Labs: 6 labs, Show→Guide→Try, completion ticks (localStorage).
- `/pricing` Basic KES 0 / Premium KES 10 per learner per day / Teacher free,
  cost estimator, 7-day free trial, no auto-renewal. Payment stays on the
  existing M-Pesa till/Daraja flow — no PIN is ever collected on site.
- `/parents` up to 3 learner profiles per parent phone, weekly progress, safety.
- `/teachers` free teacher tools beside the existing schemes desk.

## Engine
`src/lib/learning/catalog.ts` + `engine.ts` (pure, unit-tested):
adaptive level, scoring/weakest strands, premium cost, access rules.
Tests: `src/lib/learning/engine.test.ts` (4 tests). Add it to the `test`
script list in package.json when landing.

## Notes engine (`src/lib/learning/notes.ts`, 6 tests)
The system that produces chapter notes, one template for every chapter:
learning outcomes → key inquiry questions → 5E sections (Engage, Explore,
Explain, Elaborate, Evaluate) → worked example → Try this → Check yourself
(with answer guides) → summary → glossary → revision queue.
- `generateStructuredNotes(req)` — with teacher source text it extracts key
  points/glossary/summary from that text only; with none it emits a labelled
  `[To complete]` scaffold and invents no facts (`scaffoldOnly: true`).
- `buildNotesAiPrompt(req)` — system+user prompt (Kenya CBE, grade, strand,
  EN/Kiswahili/bilingual, Kenyan examples, originality rule, teacher source
  fenced in) requiring ONLY JSON in the StructuredNotes schema.
- `parseNotesAiResponse(text, req)` — strips fences, validates what the AI
  actually sent (scaffold fallbacks cannot mask gaps), throws with reasons.
  Teacher review before publishing is still required.
- `validateStructuredNotes` / `renderNotesMarkdown` — completeness checks and
  printable Markdown for the print/PDF pipeline. `notesForBook` ties a
  catalogue book + strand to a chapter scaffold.
Add `notes.test.ts` to the `test` script list too when landing.

## Landing checklist (branch PR, do NOT merge to production without Ian)
1. Upload these files to a new branch off the production branch
   (`feat/manus-ai-ian-tech-pwa` serves production; main is behind — confirm base).
2. Router plugin regenerates `src/routeTree.gen.ts` on dev/build; commit it.
3. Add homepage/footer links to /learn /cea /labs /pricing (index.tsx was not
   overwritten here to avoid clobbering newer homepage work).
4. CI: typecheck + tests. NOTE `npm run build` also runs `db:migrate` —
   preview builds can touch the database; check env before building.
5. Phase 2 (needs DB + Ian approval): learner profiles/PINs, persisted CEA
   attempts, premium token ledger tied to Daraja settlement, parent WhatsApp
   weekly summary, full question bank per subject.
