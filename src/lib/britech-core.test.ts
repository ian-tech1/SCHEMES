import assert from "node:assert/strict";
import test from "node:test";
import { CACHE, dbBackend, isPooledUrl, migrationUrl, migrationsAllowed } from "./db-config.ts";
import { recordBounce } from "./auth/guard-loop.ts";
import { isChunkLoadError } from "./chunk-reload.ts";

test("production without DATABASE_URL fails closed, local uses pglite", () => {
  assert.equal(dbBackend({ VERCEL_ENV: "production" }), "unconfigured");
  assert.equal(dbBackend({}), "pglite");
  assert.equal(dbBackend({ DATABASE_URL: "postgres://u:p@h-pooler.neon.tech/db" }), "neon");
});
test("pooled detection is boolean-only", () => {
  assert.equal(isPooledUrl("postgres://u:p@ep-x-pooler.aws.neon.tech/db"), true);
  assert.equal(isPooledUrl("postgres://u:p@ep-x.aws.neon.tech/db"), false);
  assert.equal(isPooledUrl(undefined), false);
});
test("preview builds never migrate production unless opted in", () => {
  const env = { DATABASE_URL: "postgres://u:p@h/db", VERCEL_ENV: "preview" };
  assert.equal(migrationsAllowed(env).allowed, false);
  assert.equal(migrationsAllowed({ ...env, SCHEMES_ALLOW_MIGRATIONS: "1" }).allowed, true);
  assert.equal(migrationsAllowed({ DATABASE_URL: "postgres://u:p@h/db", VERCEL_ENV: "production" }).allowed, true);
});
test("migrations prefer unpooled", () => {
  assert.equal(migrationUrl({ DATABASE_URL: "a", DATABASE_URL_UNPOOLED: "b" }), "b");
});
test("cache policy by data type", () => {
  assert.match(CACHE.privateNoStore, /no-store/);
  assert.match(CACHE.hashedAsset, /immutable/);
  assert.equal(CACHE.htmlNoCache, "no-cache");
});
test("guard loop-breaker trips after repeated bounces, resets after window", () => {
  let s = recordBounce(null, 0); assert.equal(s.tripped, false);
  s = recordBounce(s.state, 100); s = recordBounce(s.state, 200);
  s = recordBounce(s.state, 300); assert.equal(s.tripped, true);
  assert.equal(recordBounce(s.state, 60_000).tripped, false);
});
test("chunk error detection", () => {
  assert.equal(isChunkLoadError("Failed to fetch dynamically imported module"), true);
  assert.equal(isChunkLoadError("network offline"), false);
});
import { authAction, resolveAuthState } from "./auth/auth-state.ts";
test("auth state machine: unknown splash, 503 error-retry never sign-in", () => {
  assert.equal(authAction(resolveAuthState({ isPending: true, hasUser: false }), "/desk"), "splash");
  assert.equal(authAction(resolveAuthState({ isPending: false, hasUser: false }), "/desk"), "to-sign-in");
  assert.equal(authAction(resolveAuthState({ isPending: false, hasUser: false }), "/login"), "stay");
  assert.equal(authAction(resolveAuthState({ isPending: false, hasUser: true }), "/login"), "to-home");
  assert.equal(authAction(resolveAuthState({ isPending: false, hasUser: false, error: new Error("503") }), "/desk"), "error-retry");
});
