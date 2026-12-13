import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import mysql from "mysql2/promise";

async function main() {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) throw new Error("DATABASE_URL is required to run migrations.");
  const url = new URL(raw);
  const connection = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
    multipleStatements: true,
    ...(process.env.DATABASE_SSL === "false" ? {} : { ssl: { rejectUnauthorized: true } }),
  });
  try {
    await connection.query("CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    const files = (await readdir(join(process.cwd(), "db/migrations"))).filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name)).sort();
    const [appliedRows] = await connection.query("SELECT name FROM schema_migrations");
    const applied = new Set((appliedRows as { name: string }[]).map((row) => row.name));
    for (const name of files) {
      if (applied.has(name)) continue;
      const sql = await readFile(join(process.cwd(), "db/migrations", name), "utf8");
      await connection.query(sql);
      await connection.execute("INSERT INTO schema_migrations (name) VALUES (?)", [name]);
      console.log(`[migrate] applied ${name}`);
    }
    console.log(`[migrate] up to date (${files.length} migration file(s)).`);
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error("[migrate] failed:", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
});
