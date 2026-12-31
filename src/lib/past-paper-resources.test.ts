import assert from "node:assert/strict";
import test from "node:test";
import {
  AI_PRACTICE_NOTICE,
  KNEC_DOWNLOADS_HUB,
  LICENSED_PAPERS,
  OFFICIAL_KNEC_RESOURCES,
  PRACTICE_YEAR_NOTICE,
} from "./past-paper-resources.ts";

test("AI paper years are explicitly described as style references, not real KNEC papers", () => {
  assert.equal(AI_PRACTICE_NOTICE, "AI practice papers (not official KNEC papers)");
  assert.match(PRACTICE_YEAR_NOTICE, /style reference only/i);
  assert.match(PRACTICE_YEAR_NOTICE, /never an official or sourced paper/i);
});

test("official links point only to the KNEC downloads hub and identify the source", () => {
  assert.ok(OFFICIAL_KNEC_RESOURCES.length > 0);
  for (const resource of OFFICIAL_KNEC_RESOURCES) {
    assert.equal(resource.href, KNEC_DOWNLOADS_HUB);
    assert.equal(resource.source, "KNEC Downloads Hub");
    assert.match(resource.description, /KPSEA|KJSEA|KCSE|timetable/i);
  }
});

test("no year is presented as a licensed paper until a source and licence are catalogued", () => {
  assert.deepEqual(LICENSED_PAPERS, []);
});
