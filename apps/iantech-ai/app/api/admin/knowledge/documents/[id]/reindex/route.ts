import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireUser } from "@/lib/auth";
import { rows } from "@/lib/db";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { canManageCollection, loadCollection, reindexDocument } from "@/lib/knowledge/store";

export const runtime = "nodejs";
export const maxDuration = 120;

type Context = { params: Promise<{ id: string }> };

/**
 * Re-extract + re-chunk + re-embed one document from its stored bytes.
 * Use after configuring an embedding model, or to repair a failed index.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  const { id } = await params;
  const [document] = await rows<{ collection_id: string; filename: string }>(
    "SELECT collection_id,filename FROM knowledge_documents WHERE id=? LIMIT 1", [id],
  ).catch(() => []);
  if (!document) return jsonError("Knowledge document not found.", 404, "not_found");
  const collection = await loadCollection(document.collection_id);
  if (!collection || !canManageCollection(collection, user)) {
    return jsonError("Only the collection owner or an administrator can reindex this document.", 403, "forbidden");
  }
  try {
    const indexed = await reindexDocument(id);
    await audit("knowledge.document_reindexed", user.userId, "document", id, {
      collectionId: document.collection_id, filename: document.filename,
      chunks: indexed.chunks, embeddedChunks: indexed.embeddedChunks, embeddingModel: indexed.embeddingModel,
    });
    return NextResponse.json({
      ok: true, id, status: "ready",
      chunks: indexed.chunks,
      embeddedChunks: indexed.embeddedChunks,
      embeddingModel: indexed.embeddingModel || null,
      retrieval: indexed.embeddedChunks ? "hybrid" : "lexical",
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Reindex failed.", 400, "reindex_failed");
  }
}
