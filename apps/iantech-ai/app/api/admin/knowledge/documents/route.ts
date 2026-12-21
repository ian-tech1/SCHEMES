import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdmin, isResponse, requireUser } from "@/lib/auth";
import { execute, rows } from "@/lib/db";
import { digestBytes } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { extractText } from "@/lib/knowledge/extract";
import {
  canManageCollection, hasKnowledgeV2, indexDocumentText, loadCollection, readableCollectionSql,
} from "@/lib/knowledge/store";

export const runtime = "nodejs";
export const maxDuration = 120;
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Knowledge documents. Any signed-in user uploads into collections they own
 * (admins into any). Uploads are deduplicated by SHA-256 within the target
 * collection: a repeat upload returns 409 with the existing document ID
 * unless `force=true` is sent. Supported: PDF, DOCX, PPTX, XLSX, TXT, MD,
 * CSV. Extraction/chunking/embedding happen synchronously; embedding is
 * best-effort (lexical fallback) and reported in the response.
 */
export async function GET(request: NextRequest) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  try {
    const v2 = await hasKnowledgeV2();
    const access = v2
      ? readableCollectionSql(user.userId, isAdmin(user))
      : { sql: "c.created_by=?", params: [user.userId] };
    const collectionId = request.nextUrl.searchParams.get("collectionId");
    const status = request.nextUrl.searchParams.get("status");
    const query = request.nextUrl.searchParams.get("q")?.trim().slice(0, 120);
    const filters: string[] = [access.sql];
    const params: unknown[] = [...access.params];
    if (collectionId && z.string().uuid().safeParse(collectionId).success) { filters.push("d.collection_id=?"); params.push(collectionId); }
    if (status && ["ready", "processing", "failed"].includes(status)) { filters.push("d.status=?"); params.push(status); }
    if (query) { filters.push("d.filename ILIKE ?"); params.push(`%${query}%`); }
    const data = await rows(
      `SELECT d.id,d.collection_id,d.filename,d.mime_type,d.file_size,d.sha256,d.status,d.error_message,d.created_at,
              c.name AS collection_name,c.created_by AS collection_owner,
              ${v2 ? "d.chunk_count,d.embedded_chunks,d.embedding_model,d.indexed_at,d.updated_at" : "0 AS chunk_count,0 AS embedded_chunks,'' AS embedding_model,NULL AS indexed_at,d.created_at AS updated_at"}
         FROM knowledge_documents d
         JOIN knowledge_collections c ON c.id=d.collection_id
        WHERE ${filters.join(" AND ")}
        ORDER BY d.created_at DESC
        LIMIT 500`,
      params,
    );
    return NextResponse.json({ data }, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("Knowledge files unavailable.", 503, "service_unavailable");
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  try {
    const form = await request.formData();
    const collectionId = z.string().uuid().parse(form.get("collectionId"));
    const force = String(form.get("force") || "") === "true";
    const file = form.get("file");
    if (!(file instanceof File)) return jsonError("Upload a file.", 400, "invalid_request");
    const collection = await loadCollection(collectionId);
    if (!collection) return jsonError("Knowledge collection not found.", 404, "not_found");
    if (!canManageCollection(collection, user)) {
      return jsonError("You can only upload into collections you own. Shared collections are read-only.", 403, "forbidden");
    }
    if (file.size < 1 || file.size > MAX_BYTES) throw new Error("File size must be between 1 byte and 10 MiB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const sha256 = digestBytes(bytes);

    const [duplicate] = await rows<{ id: string; filename: string; status: string }>(
      "SELECT id,filename,status FROM knowledge_documents WHERE collection_id=? AND sha256=? ORDER BY created_at ASC LIMIT 1",
      [collectionId, sha256],
    );
    if (duplicate && !force) {
      return NextResponse.json({
        error: {
          message: `This exact file is already indexed in the collection as "${duplicate.filename}". Send force=true to index another copy.`,
          code: "duplicate_document",
        },
        duplicate: { id: duplicate.id, filename: duplicate.filename, status: duplicate.status, sha256 },
      }, { status: 409 });
    }

    const { text, format } = await extractText(file.name, bytes);
    const id = randomUUID();
    await execute(
      "INSERT INTO knowledge_documents (id,collection_id,filename,mime_type,file_size,sha256,file_bytes,extracted_text,status,uploaded_by) VALUES (?,?,?,?,?,?,?,?, 'processing',?)",
      [id, collectionId, file.name.slice(0, 255), file.type || `application/${format}`, bytes.length, sha256, bytes, text, user.userId],
    );
    try {
      const indexed = await indexDocumentText(id, text);
      await audit("knowledge.document_uploaded", user.userId, "document", id, {
        collectionId, filename: file.name, format, bytes: bytes.length,
        chunks: indexed.chunks, embeddedChunks: indexed.embeddedChunks, embeddingModel: indexed.embeddingModel,
      });
      return NextResponse.json({
        id, status: "ready", format, sha256,
        chunks: indexed.chunks,
        embeddedChunks: indexed.embeddedChunks,
        embeddingModel: indexed.embeddingModel || null,
        retrieval: indexed.embeddedChunks ? "hybrid" : "lexical",
      }, { status: 201 });
    } catch (error) {
      await execute(
        "UPDATE knowledge_documents SET status='failed',error_message=? WHERE id=?",
        [(error instanceof Error ? error.message : "Indexing failed.").slice(0, 300), id],
      ).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "File ingestion failed.";
    const status = message.includes("Supported file types") ? 415 : 400;
    return jsonError(message, status, "ingestion_failed");
  }
}

