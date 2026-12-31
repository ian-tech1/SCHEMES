import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidDiagram, mergeNotesChunks, planFullNotesChunks } from "./full-notes.ts";
test("chunk per sub-strand, merge keeps all", () => {
  assert.equal(planFullNotesChunks(["A", "B", "C"]).length, 3);
  const m = mergeNotesChunks([{ sections: [1], tryThis: ["q1"] }, { sections: [2], tryThis: ["q2"] }]);
  assert.deepEqual(m.sections, [1, 2]); assert.deepEqual(m.tryThis, ["q1", "q2"]);
});
test("diagram validation", () => {
  assert.equal(isValidDiagram({ kind: "bar", title: "Marks", labels: ["A", "B"], values: [3, 5] }), true);
  assert.equal(isValidDiagram({ kind: "bar", title: "x", labels: ["A"], values: [3, 5] }), false);
  assert.equal(isValidDiagram({ kind: "shape", title: "Tri", shape: "triangle" }), true);
});
