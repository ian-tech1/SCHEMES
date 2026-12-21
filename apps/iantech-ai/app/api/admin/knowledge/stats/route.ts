import { NextRequest, NextResponse } from "next/server";
import { isAdmin, isResponse, requireUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { knowledgeStats } from "@/lib/knowledge/store";

export const runtime = "nodejs";

/** Storage statistics: admins see the whole library, users their own. */
export async function GET(request: NextRequest) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  try {
    return NextResponse.json(
      { data: await knowledgeStats(user.userId, isAdmin(user)) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return jsonError("Knowledge statistics unavailable.", 503, "service_unavailable");
  }
}
