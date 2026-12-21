import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { listDownloads } from "@/lib/cbc/documents";

export const runtime = "nodejs";

/** Own download history (empty until migration 0005 is applied). */
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const limit = Number(request.nextUrl.searchParams.get("limit") || 100) || 100;
  const data = await listDownloads(user.userId, limit).catch(() => []);
  return NextResponse.json({ object: "list", data }, { headers: { "cache-control": "no-store" } });
}
