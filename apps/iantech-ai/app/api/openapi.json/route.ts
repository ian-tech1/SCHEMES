import { NextResponse } from "next/server";
import { openApiSpec } from "@/lib/openapi";
export const runtime = "nodejs";
export async function GET(request: Request) {
  return NextResponse.json(openApiSpec(new URL(request.url).origin), { headers: { "cache-control": "public, max-age=300" } });
}
