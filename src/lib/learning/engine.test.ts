import assert from "node:assert/strict";
import { test } from "node:test";
import { BOOKS, CEA_QUESTIONS } from "./catalog.ts";
import { canAccessBook, nextLevel, premiumCostKes, scoreAttempt } from "./engine.ts";
test("catalogue covers grades 7-11 with free subjects", () => {
  assert.equal(BOOKS.filter((b) => b.grade === 7).length, 8);
  assert.ok(BOOKS.length >= 60);
  assert.ok(BOOKS.some((b) => b.free));
});
test("adaptive level climbs and drops within 1-8", () => {
  assert.equal(nextLevel(3, true), 4); assert.equal(nextLevel(3, false), 2);
  assert.equal(nextLevel(8, true), 8); assert.equal(nextLevel(1, false), 1);
});
test("scoring names weakest strands", () => {
  const [a, b] = CEA_QUESTIONS;
  const r = scoreAttempt([{ question: a, chosen: a.answer }, { question: b, chosen: 0 }]);
  assert.equal(r.correct, 1); assert.equal(r.weakest[0].strand, b.strand);
});
test("premium pricing and access rules", () => {
  assert.equal(premiumCostKes(2, 30), 600);
  assert.equal(canAccessBook({ role: "learner", free: false, premiumDaysLeft: 0, teacherSubjectsUsed: 0 }), false);
  assert.equal(canAccessBook({ role: "teacher", free: false, premiumDaysLeft: 0, teacherSubjectsUsed: 2 }), true);
});
