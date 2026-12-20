import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { execute, rows } from "@/lib/db";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

/** Admin documents library: list own generated documents, delete by ?id=. */
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const data = await rows(
      "SELECT id,title,document_type,provider,model,created_at FROM generated_documents WHERE created_by=? ORDER BY created_at DESC LIMIT 200",
      [user.userId],
    );
    return NextResponse.json({ data }, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("Documents are temporarily unavailable.", 503, "service_unavailable");
  }
}

export async function DELETE(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const id = request.nextUrl.searchParams.get("id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError("Invalid document ID.", 400, "invalid_request");
  try {
    const result = await execute("DELETE FROM generated_documents WHERE id=? AND created_by=?", [id, user.userId]);
    if (!result.affectedRows) return jsonError("Document not found.", 404, "not_found");
    await audit("document.deleted", user.userId, "document", id);
    return NextResponse.json({ ok: true });
  } catch {
    return jsonError("Document could not be deleted.", 503, "service_unavailable");
  }
}
