import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireUser } from "@/lib/auth";
import { execute, rows } from "@/lib/db";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { canManageCollection, canReadCollection, hasKnowledgeV2, loadCollection } from "@/lib/knowledge/store";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

async function loadDocument(id: string) {
  const v2 = await hasKnowledgeV2();
  const [document] = await rows<Record<string, unknown> & { collection_id: string; filename: string }>(
    `SELECT d.id,d.collection_id,d.filename,d.mime_type,d.file_size,d.sha256,d.status,d.error_message,
            d.uploaded_by,d.created_at,LEFT(d.extracted_text,4000) AS extracted_preview,
            LENGTH(d.extracted_text) AS extracted_chars,
            ${v2 ? "d.chunk_count,d.embedded_chunks,d.embedding_model,d.indexed_at,d.updated_at" : "0 AS chunk_count,0 AS embedded_chunks,'' AS embedding_model,NULL AS indexed_at,d.created_at AS updated_at"}
       FROM knowledge_documents d WHERE d.id=? LIMIT 1`,
    [id],
  );
  return document || null;
}

export async function GET(request: NextRequest, { params }: Context) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  const { id } = await params;
  const document = await loadDocument(id).catch(() => null);
  if (!document) return jsonError("Knowledge document not found.", 404, "not_found");
  const collection = await loadCollection(document.collection_id);
  if (!collection || !(await canReadCollection(collection, user))) {
    return jsonError("Knowledge document not found.", 404, "not_found");
  }
  const chunks = await rows(
    "SELECT chunk_index,LEFT(chunk_text,600) AS preview,token_estimate FROM knowledge_chunks WHERE document_id=? ORDER BY chunk_index LIMIT 50",
    [id],
  );
  return NextResponse.json({
    data: { ...document, collection_name: collection.name, can_manage: canManageCollection(collection, user), chunks },
  }, { headers: { "cache-control": "no-store" } });
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  const { id } = await params;
  const document = await loadDocument(id).catch(() => null);
  if (!document) return jsonError("Knowledge document not found.", 404, "not_found");
  const collection = await loadCollection(document.collection_id);
  if (!collection || !canManageCollection(collection, user)) {
    return jsonError("Only the collection owner or an administrator can delete this document.", 403, "forbidden");
  }
  await execute("DELETE FROM knowledge_documents WHERE id=?", [id]);
  await audit("knowledge.document_deleted", user.userId, "document", id, {
    collectionId: document.collection_id, filename: document.filename,
  });
  return NextResponse.json({ ok: true });
}
