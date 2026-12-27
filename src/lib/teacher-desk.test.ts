import assert from "node:assert/strict";
import test from "node:test";
import { can, coverage, docOutline, normalizeKePhone, PLANS, tickTaught } from "./teacher-desk.ts";

test("all document kinds outline", () => {
  for (const kind of ["scheme", "lesson", "notes", "cat", "exam", "records"] as const)
    assert.ok(docOutline({ kind, grade: 7, subject: "Maths", strand: "Algebra" }).length > 2);
  assert.equal(docOutline({ kind: "scheme", grade: 7, subject: "Maths", strand: "Algebra", weeks: 10 }).length, 11);
});
test("class memory tick + coverage", () => {
  let mem = { classId: "g7n", taught: [] as string[], updatedAt: "" };
  mem = tickTaught(mem, "Fractions"); mem = tickTaught(mem, "Decimals");
  assert.deepEqual(coverage(mem, ["Fractions", "Decimals", "Ratio"]), { done: 2, total: 3, percent: 67, next: "Ratio" });
  mem = tickTaught(mem, "Fractions"); assert.equal(coverage(mem, ["Fractions"]).done, 0);
});
test("pricing free1/Solo250/Pro600/school300", () => {
  assert.deepEqual(PLANS.map((p) => p.priceKes), [0, 250, 600, 300]);
});
test("phone OTP normalization + roles", () => {
  assert.equal(normalizeKePhone("0712 345 678"), "+254712345678");
  assert.equal(normalizeKePhone("+254112345678"), "+254112345678");
  assert.equal(normalizeKePhone("123"), null);
  assert.ok(can("head", "approve schemes")); assert.ok(!can("parent", "approve schemes"));
  assert.ok(can("bom", "view coverage summaries")); assert.ok(can("sba", "moderate assessments"));
});
