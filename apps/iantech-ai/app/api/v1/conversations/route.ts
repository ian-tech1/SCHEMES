import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { rows } from "@/lib/db";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

/** List conversations owned by the calling API key. */
export async function GET(request: NextRequest) {
  const key = await authenticateApiKey(request, "chat:completions");
  if (key instanceof Response) return key;
  const limit = Math.min(100, Math.max(1, Number(request.nextUrl.searchParams.get("limit") || 50) || 50));
  try {
    const data = await rows(
      "SELECT c.id,c.title,c.created_at,c.updated_at,COUNT(m.id) AS messages FROM conversations c LEFT JOIN conversation_messages m ON m.conversation_id=c.id WHERE c.api_key_id=? GROUP BY c.id ORDER BY c.updated_at DESC LIMIT ?",
      [key.id, limit],
    );
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/conversations", success: true });
    return NextResponse.json({ object: "list", data }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/conversations", success: false, errorCode: "service_unavailable" }); } catch { /* Preserve error. */ }
    return jsonError("Conversations are temporarily unavailable.", 503, "service_unavailable");
  }
}
