import assert from "node:assert/strict";
import { test } from "node:test";
import { darajaCallbackDecision } from "./daraja-settlement.ts";

test("an unverified callback never settles a payment", () => {
  // Forged or premature callback: no settled answer from Safaricom yet.
  assert.equal(darajaCallbackDecision(null), "wait");
});

test("only Safaricom's verified success marks a payment paid", () => {
  assert.equal(darajaCallbackDecision({ resultCode: 0 }), "paid");
});

test("a verified failure settles as failed, not paid", () => {
  assert.equal(darajaCallbackDecision({ resultCode: 1032 }), "failed");
  assert.equal(darajaCallbackDecision({ resultCode: 1 }), "failed");
});
