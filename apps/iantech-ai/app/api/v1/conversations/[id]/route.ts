import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { execute, rows } from "@/lib/db";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const idSchema = z.string().uuid();

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) return jsonError("Invalid conversation ID.", 400, "invalid_request");
  const key = await authenticateApiKey(request, "chat:completions");
  if (key instanceof Response) return key;
  try {
    const [conversation] = await rows<{ id: string; title: string; created_at: string; updated_at: string }>(
      "SELECT id,title,created_at,updated_at FROM conversations WHERE id=? AND api_key_id=? LIMIT 1", [id, key.id],
    );
    if (!conversation) {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/conversations/[id]", success: false, errorCode: "not_found" });
      return jsonError("Conversation not found for this API key.", 404, "not_found", { "x-request-id": key.requestId });
    }
    const messages = await rows("SELECT role,content,provider,model,prompt_tokens,completion_tokens,created_at FROM conversation_messages WHERE conversation_id=? ORDER BY id", [id]);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/conversations/[id]", success: true });
    return NextResponse.json({ ...conversation, messages }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    return jsonError("Conversation is temporarily unavailable.", 503, "service_unavailable");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) return jsonError("Invalid conversation ID.", 400, "invalid_request");
  const key = await authenticateApiKey(request, "chat:completions");
  if (key instanceof Response) return key;
  try {
    const result = await execute("DELETE FROM conversations WHERE id=? AND api_key_id=?", [id, key.id]);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/conversations/[id]", success: Boolean(result.affectedRows), errorCode: result.affectedRows ? "" : "not_found" });
    if (!result.affectedRows) return jsonError("Conversation not found for this API key.", 404, "not_found", { "x-request-id": key.requestId });
    return NextResponse.json({ ok: true, id }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    return jsonError("Conversation could not be deleted.", 503, "service_unavailable");
  }
}
