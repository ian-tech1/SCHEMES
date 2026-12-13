import { NextResponse } from "next/server";
import { rows } from "@/lib/db";

export const runtime = "nodejs";
export async function GET() {
  const checkedAt = new Date().toISOString();
  try {
    await rows("SELECT 1 AS ok");
    return NextResponse.json({ status: "ok", service: "IAN TECH AI", version: "v1", database: "ready", checkedAt }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "degraded", service: "IAN TECH AI", version: "v1", database: "unavailable", checkedAt }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
