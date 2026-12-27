import type { CeaQuestion } from "./catalog.ts";
export const clampLevel = (n: number) => Math.min(8, Math.max(1, Math.round(n)));
/** Adaptive CEA: correct climbs one level, wrong drops one (levels 1–8, start 3). */
export function nextLevel(current: number, correct: boolean) { return clampLevel(current + (correct ? 1 : -1)); }
export interface Answer { question: CeaQuestion; chosen: number }
export function scoreAttempt(answers: Answer[]) {
  const total = answers.length;
  const correct = answers.filter((a) => a.chosen === a.question.answer).length;
  const byStrand = new Map<string, { total: number; correct: number }>();
  for (const a of answers) {
    const row = byStrand.get(a.question.strand) ?? { total: 0, correct: 0 };
    row.total += 1; if (a.chosen === a.question.answer) row.correct += 1;
    byStrand.set(a.question.strand, row);
  }
  const weakest = [...byStrand.entries()]
    .map(([strand, r]) => ({ strand, ...r, pct: r.total ? Math.round((r.correct / r.total) * 100) : 0 }))
    .sort((a, b) => a.pct - b.pct || b.total - a.total).slice(0, 3);
  return { total, correct, pct: total ? Math.round((correct / total) * 100) : 0, weakest };
}
/** Premium is KES 10 per learner per day, no bulk discount, no auto-renewal. */
export function premiumCostKes(learners: number, days: number) {
  return Math.max(0, Math.floor(learners)) * Math.max(0, Math.floor(days)) * 10;
}
export type Role = "learner" | "parent" | "teacher";
export function canAccessBook(opts: { role: Role; free: boolean; premiumDaysLeft: number; teacherSubjectsUsed: number }) {
  if (opts.free) return true;
  if (opts.role === "teacher") return opts.teacherSubjectsUsed < 3;
  return opts.premiumDaysLeft > 0;
}
export function pickQuestions(pool: CeaQuestion[], grade: number, subject: string, count: number) {
  const exact = pool.filter((q) => q.grade === grade && q.subject === subject);
  const fallback = pool.filter((q) => q.subject === subject);
  return (exact.length ? exact : fallback).slice(0, Math.max(1, count));
}
