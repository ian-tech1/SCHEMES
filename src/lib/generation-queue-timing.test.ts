import assert from "node:assert/strict";
import { test } from "node:test";
import { generationPollDelay } from "./generation-queue-timing.ts";

test("generation status checks start quickly and then back off to a bounded interval", () => {
  assert.deepEqual(
    Array.from({ length: 8 }, (_, index) => generationPollDelay(index)),
    [350, 600, 900, 1300, 1800, 2400, 2400, 2400],
  );
});

test("generation polling handles invalid and negative indices safely", () => {
  assert.equal(generationPollDelay(-1), 350);
  assert.equal(generationPollDelay(Number.NaN), 350);
  assert.equal(generationPollDelay(Number.POSITIVE_INFINITY), 350);
});
