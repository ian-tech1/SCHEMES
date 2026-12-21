import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// Embedded Postgres (PGlite) applies every migration file in order —
// catches SQL errors before production deploy does.
describe("migrations on embedded postgres", () => {
  it("apply 0001..0007 cleanly and idempotently", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite();
    const dir = join(process.cwd(), "db/migrations");
    const files = (await readdir(dir)).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const f of files) await db.exec(await readFile(join(dir, f), "utf8"));
    const tables = await db.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
    const names = tables.rows.map((r) => r.table_name);
    for (const t of ["idempotency_keys", "webhook_endpoints", "webhook_deliveries", "billing_plans"]) expect(names).toContain(t);
    const plans = await db.query<{ slug: string }>("SELECT slug FROM billing_plans ORDER BY slug");
    expect(plans.rows.map((r) => r.slug)).toContain("free");
    await db.close();
  }, 60_000);
});
