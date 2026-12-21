import { spawnSync } from "node:child_process";
// Production deploys apply additive migrations first (fail loudly).
// Preview/local builds never touch a database unless MIGRATE_ON_BUILD=1.
const shouldMigrate = process.env.DATABASE_URL && (process.env.VERCEL_ENV === "production" || process.env.MIGRATE_ON_BUILD === "1");
if (shouldMigrate) {
  console.log("[build] applying database migrations (production)…");
  const m = spawnSync("npx", ["tsx", "scripts/migrate.ts"], { stdio: "inherit" });
  if (m.status !== 0) { console.error("[build] migration failed — aborting build"); process.exit(m.status ?? 1); }
} else {
  console.log("[build] skipping migrations (not a production deploy or no DATABASE_URL)");
}
const b = spawnSync("npx", ["next", "build"], { stdio: "inherit" });
process.exit(b.status ?? 1);
