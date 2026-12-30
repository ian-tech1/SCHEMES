import assert from "node:assert/strict";
import test from "node:test";
import { joinTextbooks, normalizeTextbooks } from "./cbe-types.ts";

test("normalizeTextbooks accepts a legacy string brief", () => {
  assert.deepEqual(
    normalizeTextbooks("  English Grade 7  ").map((b) => b.title),
    ["English Grade 7"],
  );
  assert.equal(joinTextbooks("Book A; Book B"), "Book A, Book B");
});

test("normalizeTextbooks accepts string and object arrays", () => {
  assert.equal(joinTextbooks(["Book A", { title: "Book B", publisher: "KICD" }]), "Book A, Book B");
  assert.equal(normalizeTextbooks([{ name: "Book C", guide: "teacher" }])[0].guide, "teacher");
});

test("normalizeTextbooks tolerates empty values", () => {
  assert.deepEqual(normalizeTextbooks(undefined), []);
  assert.deepEqual(normalizeTextbooks(""), []);
  assert.equal(joinTextbooks(null), "");
});
