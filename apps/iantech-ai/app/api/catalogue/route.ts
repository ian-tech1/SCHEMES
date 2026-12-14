import { NextResponse } from "next/server";
import { publicCatalogue } from "@/lib/api-catalogue";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    service: "IAN TECH AI",
    version: "v1",
    ...publicCatalogue(),
  }, { headers: { "cache-control": "public, max-age=300" } });
}
