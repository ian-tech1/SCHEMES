import { NextResponse } from "next/server";
import { rows } from "@/lib/db";
import { schemaStatus } from "@/lib/migrations";
export const runtime = "nodejs";
export async function GET() {
  const checkedAt = new Date().toISOString();
  try {
    await rows("SELECT 1 AS ok");
    let schema: ReturnType<typeof schemaStatus> | { version: string; missing: string[]; upToDate: boolean } = { version: "unknown", missing: [], upToDate: false };
    try {
      const applied = await rows<{ name: string }>("SELECT name FROM schema_migrations");
      schema = schemaStatus(applied.map((r) => r.name));
    } catch { /* schema_migrations absent pre-0001 */ }
    const ok = schema.upToDate;
    return NextResponse.json({ status: ok ? "ok" : "degraded", service: "IAN TECH AI", version: "v1", database: "ready", schema, checkedAt }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "degraded", service: "IAN TECH AI", version: "v1", database: "unavailable", checkedAt }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
