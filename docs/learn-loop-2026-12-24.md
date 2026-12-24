# Learn loop tranche (2026-12-24)

Inspired by public Keybaki scrape (`~/workspace/keybaki-scrape.md`); original
implementation, no copied content/branding/book text.

Added: `/learn` page (Learn→Do→Prove→Adapt), Grades 7–11 library catalogue
(65 subjects, 2 free per grade), sample competency check with explanations,
competency band + weakest-sub-strand revision queue, computer-labs tracks
(51 activities), senior pathways/core, KES 10/learner/day estimator.
Pure logic in `src/lib/learn-loop.ts`, tests `src/lib/learn-loop.test.ts`
(wired into `npm test`), nav link in shell, route tree regenerated.

Not yet: real book content, accounts/PIN, M-Pesa day-pass purchase, offline
bookmark sync, teacher planner/presenter — need content + backend decisions.
No production merge/deploy done.
