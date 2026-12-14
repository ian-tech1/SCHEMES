import test from "node:test";
import assert from "node:assert/strict";
import { centralAiConfig, centralAiTask } from "./central-ai.server.ts";

test("central AI stays local unless mode, URL, and key are configured", () => {
  const previous = {
    mode: process.env.IANTECH_AI_MODE,
    url: process.env.IANTECH_AI_BASE_URL,
    key: process.env.IANTECH_AI_API_KEY,
  };
  delete process.env.IANTECH_AI_MODE;
  delete process.env.IANTECH_AI_BASE_URL;
  delete process.env.IANTECH_AI_API_KEY;
  assert.equal(centralAiConfig().mode, "local");
  Object.assign(process.env, {
    IANTECH_AI_MODE: "central",
    IANTECH_AI_BASE_URL: "https://ai.example.test/",
    IANTECH_AI_API_KEY: "ITAI_test",
  });
  assert.equal(centralAiConfig().mode, "central");
  assert.equal(centralAiConfig().baseUrl, "https://ai.example.test");
  if (previous.mode === undefined) delete process.env.IANTECH_AI_MODE;
  else process.env.IANTECH_AI_MODE = previous.mode;
  if (previous.url === undefined) delete process.env.IANTECH_AI_BASE_URL;
  else process.env.IANTECH_AI_BASE_URL = previous.url;
  if (previous.key === undefined) delete process.env.IANTECH_AI_API_KEY;
  else process.env.IANTECH_AI_API_KEY = previous.key;
});

test("central task names match the existing Schemes document kinds", () => {
  assert.equal(centralAiTask("scheme"), "scheme");
  assert.equal(centralAiTask("lesson"), "lesson-plan");
  assert.equal(centralAiTask("notes"), "notes");
  assert.equal(centralAiTask("revision"), "revision");
});
