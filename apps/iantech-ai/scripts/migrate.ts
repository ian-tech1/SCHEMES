import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

const { Client } = pg;

function normalizeConnectionString(raw: string) {
  return raw.replace(/([?&]sslmode=)(prefer|require|verify-ca)(?=(&|$))/i, "$1verify-full");
}

async function main() {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) throw new Error("DATABASE_URL is required to run migrations.");
  if (!/^postgres(?:ql)?:/i.test(raw)) throw new Error("DATABASE_URL must be a PostgreSQL URL.");
  const client = new Client({ connectionString: normalizeConnectionString(raw), ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: true } });
  await client.connect();
  try {
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    const files = (await readdir(join(process.cwd(), "db/migrations"))).filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name)).sort();
    const appliedRows = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const applied = new Set(appliedRows.rows.map((row) => row.name));
    for (const name of files) {
      if (applied.has(name)) continue;
      const sql = await readFile(join(process.cwd(), "db/migrations", name), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
        console.log(`[migrate] applied ${name}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
    console.log(`[migrate] up to date (${files.length} migration file(s)).`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("[migrate] failed:", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
});
