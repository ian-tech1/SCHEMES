import assert from "node:assert/strict";
import { test } from "node:test";
import { LAB_TRACKS, competencyBand, dayPassCostKes, freeSubjectsFor, libraryCount, revisionQueue, scoreQuiz } from "./learn-loop.ts";

test("catalogue covers grades 7-11 with senior expansion", () => {
  assert.equal(libraryCount(), 8 * 3 + 14 + 27);
  assert.deepEqual(freeSubjectsFor(8), ["English", "Social Studies"]);
  assert.deepEqual(freeSubjectsFor(11), ["English", "ICT"]);
});
test("day pass estimator: KES 10 per learner per day, clamped", () => {
  assert.equal(dayPassCostKes(1, 30), 300);
  assert.equal(dayPassCostKes(3, 7), 210);
  assert.equal(dayPassCostKes(-2, 10), 0);
});
test("quiz scoring gives partial credit and competency band", () => {
  const r = scoreQuiz([
    { strand: "Numbers", subStrand: "Fractions", correct: true },
    { strand: "Numbers", subStrand: "Fractions", correct: false, partial: 0.5 },
    { strand: "Algebra", subStrand: "Equations", correct: false },
  ]);
  assert.equal(r.percent, 50);
  assert.equal(r.band, "ME");
  assert.equal(competencyBand(90), "EE");
  assert.equal(competencyBand(10), "BE");
});
test("revision queue lists weakest sub-strands first, max three", () => {
  const q = revisionQueue([
    { strand: "A", subStrand: "a1", correct: true },
    { strand: "B", subStrand: "b1", correct: false },
    { strand: "C", subStrand: "c1", correct: false, partial: 0.5 },
  ]);
  assert.deepEqual(q.map((s) => s.subStrand), ["b1", "c1"]);
});
test("labs total 51 activities", () => {
  assert.equal(LAB_TRACKS.reduce((s, t) => s + t.activities, 0), 51);
});
