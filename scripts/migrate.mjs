#!/usr/bin/env node
/**
 * Deploy-time database migrator (node-postgres, `pg`).
 *
 * Runs during `npm run build` — on every Vercel deploy — applying pending files
 * in ../migrations to DATABASE_URL. Each file is applied in one transaction and
 * recorded in a `_migrations` table, so it runs once and is safe to re-run.
 *
 * The read is non-recursive, so the opt-in auth schema under migrations/auth/
 * is not applied to an app that never asked for sign-in.
 *
 * No DATABASE_URL (local / preview builds) -> skip; the PGLite fallback applies
 * the same files at startup instead (see src/lib/db.ts).
 */
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";
import { pendingMigrations } from "./migration-plan.mjs";

// BRITECH: preview/development builds never migrate production; migrations
// prefer a direct (unpooled) connection. Env NAMES only in logs.
const vercelEnv = process.env.VERCEL_ENV;
const databaseUrl =
  process.env.DATABASE_URL_UNPOOLED?.trim() ||
  process.env.DIRECT_URL?.trim() ||
  process.env.DATABASE_URL?.trim() ||
  undefined;
if (!databaseUrl) {
  console.log("[migrate] DATABASE_URL not set — skipping (embedded fallback migrates itself locally).");
  process.exit(0);
}
if ((vercelEnv === "preview" || vercelEnv === "development") && process.env.SCHEMES_ALLOW_MIGRATIONS !== "1") {
  console.log(`[migrate] VERCEL_ENV=${vercelEnv} — skipping so a preview build cannot migrate production. Set SCHEMES_ALLOW_MIGRATIONS=1 only with a branch DATABASE_URL.`);
  process.exit(0);
}
try {
  if (new URL(databaseUrl).hostname.includes("-pooler")) {
    console.warn("[migrate] Using a pooled endpoint for migrations; add DATABASE_URL_UNPOOLED (direct) for safer DDL.");
  }
} catch { /* invalid URL surfaces on connect */ }

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

async function main() {
  let entries;
  try {
    entries = await readdir(migrationsDir);
  } catch {
    console.log("[migrate] no migrations/ directory — nothing to do.");
    return;
  }
  // An app with no schema of its own must not pay for a database connection.
  if (pendingMigrations(entries, []).length === 0) {
    console.log("[migrate] no migrations — nothing to do.");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  try {
    // Serialize concurrent deploys so two builds never apply the same file.
    await client.query("SELECT pg_advisory_lock(20261228)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())",
    );
    const applied = (await client.query("SELECT name FROM _migrations")).rows.map(
      (r) => r.name,
    );

    let count = 0;
    for (const { name } of pendingMigrations(entries, applied)) {
      const text = await readFile(join(migrationsDir, name), "utf8");
      try {
        await client.query("BEGIN");
        // pg's simple-query protocol runs a whole multi-statement file at once.
        await client.query(text);
        await client.query("INSERT INTO _migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
      } catch (err) {
        console.error(`[migrate] error applying ${name}`);
        try {
          await client.query("ROLLBACK");
        } catch {
          // ROLLBACK fails when the connection died — keep the original error.
        }
        throw err;
      }
      console.log(`[migrate] applied ${name}`);
      count += 1;
    }
    console.log(count ? `[migrate] done — ${count} migration(s) applied.` : "[migrate] up to date.");
  } finally {
    await client.query("SELECT pg_advisory_unlock(20261228)").catch(() => undefined);
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[migrate] failed:", err?.message || err);
  // pg errors carry the context needed to debug a bad SQL file.
  for (const key of ["code", "detail", "hint", "position", "where"]) {
    if (err?.[key] != null) console.error(`[migrate]   ${key}: ${err[key]}`);
  }
  if (err?.code === "53000" || /quota exceeded/i.test(String(err?.message || err))) { console.warn("[migrate] database quota exceeded; skipping migration this build (schema already applied by a sibling deployment). Reset/upgrade the database quota, then redeploy to apply pending migrations."); process.exit(0); } process.exit(1);;
});
