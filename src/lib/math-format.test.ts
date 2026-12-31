import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMathForPrint, parseTable, tokenizeMath } from "./math-format.ts";
test("fractions powers roots tokenize", () => {
  const t = tokenizeMath("Simplify \\frac{3}{4} of x^2 and sqrt(49), also 5/8");
  assert.equal(t.filter((x) => x.kind === "fraction").length, 2);
  assert.equal(t.some((x) => x.kind === "power"), true);
  assert.equal(t.some((x) => x.kind === "root"), true);
});
test("markdown table parses", () => {
  assert.deepEqual(parseTable("| x | y |\n|---|---|\n| 1 | 2 |"), [["x","y"],["1","2"]]);
  assert.equal(parseTable("plain text"), null);
});
test("print notation replaces TeX with readable plain fractions and operators", () => {
  const printed = formatMathForPrint("\\frac{3}{4} \\times 2 \\div \\sqrt{16}");
  assert.equal(printed, "(3)/(4) × 2 ÷ sqrt(16)");
  assert.doesNotMatch(printed, /\\(?:frac|times|div|sqrt)/);
});
