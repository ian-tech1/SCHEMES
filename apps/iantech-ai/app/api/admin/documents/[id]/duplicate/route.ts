import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { duplicateDocument, getDocument } from "@/lib/cbc/documents";
import { documentResponse } from "@/lib/cbc/document-ops";

export const runtime = "nodejs";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  const copyId = await duplicateDocument(id, user.userId).catch(() => null);
  if (!copyId) return jsonError("Document not found.", 404, "not_found");
  await audit("document.duplicated", user.userId, "document", copyId, { sourceId: id });
  const copy = await getDocument(copyId, user.userId);
  return NextResponse.json(copy ? documentResponse(copy) : { id: copyId }, { status: 201 });
}
