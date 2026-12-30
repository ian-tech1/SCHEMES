# Advanced notes + mathematics fix (2026-12-29)
Ian supplied All_Grade_9_Notes.zip (11 PDFs, 1,043 pages; Mathematics 271pp, 168 examples, 133 solutions). Structure learned only, no text copied: STRAND/SUB-STRAND headings, definitions, rules/steps, many worked examples, tables/figures, exercise+assignment.
Already in Schemes: contents/outcomes/prerequisite/vocabulary 6-8, section per sub-strand, 2 worked examples, exercise 8, assignment 3-5, worked answers, mistakes, recap, quality gates.
Gap fixed here: maths was plain text (3/4, x^2 unreadable, no tables).
- src/lib/math-format.ts (new): tokenize \frac{a}{b}, a/b, x^2, sqrt(), markdown tables; MATHS_NOTATION_RULES prompt block (Given/Find, Step 1.. one operation/line, units, Answer:, check, table/diagram per section, easy→exam, wrong vs correct).
- src/components/math-text.tsx (new): stacked fractions, superscript powers, root bar, styled tables, print-friendly.
- src/components/doc-view.tsx: MathText in categories, worked examples, exercise, answers.
- src/lib/ai.server.ts: notes prompt includes MATHS_NOTATION_RULES for Mathematics.
- src/lib/ai-quality-gates.ts: maths notes rejected unless examples have Step 1 + Answer: and \frac or table present (regenerate/fallback).
- src/lib/math-format.test.ts: 2 tests pass. tsc: no errors in changed files (pre-existing LearningHub/shell route errors in snapshot).
Parent: browser GitHub ian-tech1, diff vs production branch feat/manus-ai-ian-tech-pwa before upload (snapshot lags), one batched PR, auto-merge CI green, one deployment, verify live maths notes example. Do not upload supplied PDFs/text.
Before: "3/4 of 24 = 18" plain. After: stacked fraction, Step 1: \frac{3}{4} × 24, Step 2: 3 × 6 = 18, Answer: 18, Check: 18 ÷ 24 = \frac{3}{4}.
