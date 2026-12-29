import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTable, tokenizeMath } from "./math-format.ts";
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
