import { rows, withTransaction } from "@/lib/db";
import { chunkText } from "@/lib/knowledge/chunk";
import { embedTexts } from "@/lib/knowledge/embeddings";
import { extractText } from "@/lib/knowledge/extract";

/**
 * Database helpers for knowledge collections/documents: schema probing
 * (migration 0006 may not be applied yet when code first deploys), access
 * scoping, chunk replacement with embeddings, and storage statistics.
 */

let schemaCache: { value: boolean; checkedAt: number } | null = null;

/** True when migration 0006 knowledge columns/tables exist. Cached 60s. */
export async function hasKnowledgeV2(): Promise<boolean> {
  if (schemaCache && Date.now() - schemaCache.checkedAt < 60_000) return schemaCache.value;
  try {
    const found = await rows<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name='knowledge_chunks' AND column_name='embedding' UNION ALL SELECT column_name FROM information_schema.columns WHERE table_name='knowledge_collections' AND column_name='visibility'",
    );
    schemaCache = { value: found.length >= 2, checkedAt: Date.now() };
  } catch {
    schemaCache = { value: false, checkedAt: Date.now() };
  }
  return schemaCache.value;
}

/**
 * SQL fragment (for alias `c` = knowledge_collections) restricting to
 * collections a user may read: their own, `shared` collections (admin- or
 * user-published to everyone), and collections explicitly shared with them.
 * Admins additionally see everything in management views (`adminAll`).
 * Returns null when the pre-0006 schema forces owner-only access.
 */
export function readableCollectionSql(userId: string, adminAll = false): { sql: string; params: unknown[] } {
  if (adminAll) return { sql: "1=1", params: [] };
  return {
    sql: "(c.created_by=? OR c.visibility='shared' OR EXISTS (SELECT 1 FROM knowledge_collection_shares s WHERE s.collection_id=c.id AND s.user_id=?))",
    params: [userId, userId],
  };
}

/** Resolve share targets given as user IDs or email addresses. */
export async function resolveShareUsers(identifiers: string[]): Promise<{ userId: string; email: string; displayName: string }[]> {
  const wanted = [...new Set(identifiers.map((item) => item.trim()).filter(Boolean))].slice(0, 50);
  if (!wanted.length) return [];
  const placeholders = wanted.map(() => "?").join(",");
  const found = await rows<{ user_id: string; email: string; display_name: string }>(
    `SELECT user_id,email,display_name FROM app_users WHERE user_id IN (${placeholders}) OR lower(email) IN (${placeholders})`,
    [...wanted, ...wanted.map((item) => item.toLowerCase())],
  );
  return found.map((row) => ({ userId: row.user_id, email: row.email, displayName: row.display_name }));
}

export type IndexResult = {
  chunks: number;
  embeddedChunks: number;
  embeddingModel: string;
  text: string;
};

/**
 * (Re)build the chunks for one document from extracted text: chunk, embed
 * when a provider embedding model is available (non-fatal otherwise), and
 * replace the stored chunks atomically.
 */
export async function indexDocumentText(documentId: string, text: string): Promise<IndexResult> {
  const chunks = chunkText(text);
  if (!chunks.length) throw new Error("No readable text was found in this file.");
  const embedded = await embedTexts(chunks);
  const v2 = await hasKnowledgeV2();
  await withTransaction(async (connection) => {
    await connection.execute("DELETE FROM knowledge_chunks WHERE document_id=?", [documentId]);
    for (let index = 0; index < chunks.length; index++) {
      const vector = embedded?.vectors[index];
      if (v2 && vector) {
        await connection.execute(
          "INSERT INTO knowledge_chunks (document_id,chunk_index,chunk_text,token_estimate,embedding,embedding_model,embedding_dimensions) VALUES (?,?,?,?,?,?,?)",
          [documentId, index, chunks[index], Math.ceil(chunks[index].length / 4), JSON.stringify(vector), embedded.model, vector.length],
        );
      } else {
        await connection.execute(
          "INSERT INTO knowledge_chunks (document_id,chunk_index,chunk_text,token_estimate) VALUES (?,?,?,?)",
          [documentId, index, chunks[index], Math.ceil(chunks[index].length / 4)],
        );
      }
    }
    if (v2) {
      await connection.execute(
        "UPDATE knowledge_documents SET status='ready',error_message='',extracted_text=?,chunk_count=?,embedded_chunks=?,embedding_model=?,indexed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [text, chunks.length, embedded ? chunks.length : 0, embedded?.model || "", documentId],
      );
    } else {
      await connection.execute(
        "UPDATE knowledge_documents SET status='ready',error_message='',extracted_text=? WHERE id=?",
        [text, documentId],
      );
    }
  });
  return {
    chunks: chunks.length,
    embeddedChunks: embedded ? chunks.length : 0,
    embeddingModel: embedded?.model || "",
    text,
  };
}

/** Re-extract a stored document from its original bytes and re-index it. */
export async function reindexDocument(documentId: string): Promise<IndexResult> {
  const [document] = await rows<{ filename: string; file_bytes: Buffer }>(
    "SELECT filename,file_bytes FROM knowledge_documents WHERE id=? LIMIT 1", [documentId],
  );
  if (!document) throw new Error("Knowledge document not found.");
  const { text } = await extractText(document.filename, Buffer.from(document.file_bytes));
  return indexDocumentText(documentId, text);
}

export type KnowledgeStats = {
  scope: "all" | "own";
  collections: number;
  sharedCollections: number;
  documents: number;
  readyDocuments: number;
  failedDocuments: number;
  chunks: number;
  embeddedChunks: number;
  storedBytes: number;
  extractedChars: number;
  byFormat: { format: string; documents: number; bytes: number }[];
  embeddingModels: { model: string; chunks: number }[];
};

/** Storage statistics. Admins see the whole library; users see their own. */
export async function knowledgeStats(userId: string, isAdmin: boolean): Promise<KnowledgeStats> {
  const v2 = await hasKnowledgeV2();
  const scopeSql = isAdmin ? "1=1" : "c.created_by=?";
  const scopeParams = isAdmin ? [] : [userId];
  const [totals] = await rows<Record<string, number | string>>(
    `SELECT COUNT(DISTINCT c.id) AS collections,
            ${v2 ? "COUNT(DISTINCT CASE WHEN c.visibility='shared' THEN c.id END)" : "0"} AS shared_collections,
            COUNT(DISTINCT d.id) AS documents,
            COUNT(DISTINCT CASE WHEN d.status='ready' THEN d.id END) AS ready_documents,
            COUNT(DISTINCT CASE WHEN d.status='failed' THEN d.id END) AS failed_documents,
            COALESCE(SUM(d.file_size),0) AS stored_bytes,
            COALESCE(SUM(LENGTH(d.extracted_text)),0) AS extracted_chars
       FROM knowledge_collections c
       LEFT JOIN knowledge_documents d ON d.collection_id=c.id
      WHERE ${scopeSql}`,
    scopeParams,
  );
  const [chunkTotals] = await rows<Record<string, number | string>>(
    `SELECT COUNT(k.id) AS chunks,
            ${v2 ? "COUNT(k.embedding)" : "0"} AS embedded_chunks
       FROM knowledge_chunks k
       JOIN knowledge_documents d ON d.id=k.document_id
       JOIN knowledge_collections c ON c.id=d.collection_id
      WHERE ${scopeSql}`,
    scopeParams,
  );
  const byFormat = await rows<{ format: string; documents: number; bytes: number }>(
    `SELECT lower(substring(d.filename from '\\.([a-z0-9]+)$')) AS format, COUNT(d.id) AS documents, COALESCE(SUM(d.file_size),0) AS bytes
       FROM knowledge_documents d JOIN knowledge_collections c ON c.id=d.collection_id
      WHERE ${scopeSql} GROUP BY 1 ORDER BY documents DESC`,
    scopeParams,
  );
  const embeddingModels = v2 ? await rows<{ model: string; chunks: number }>(
    `SELECT k.embedding_model AS model, COUNT(k.id) AS chunks
       FROM knowledge_chunks k JOIN knowledge_documents d ON d.id=k.document_id
       JOIN knowledge_collections c ON c.id=d.collection_id
      WHERE ${scopeSql} AND k.embedding IS NOT NULL GROUP BY 1 ORDER BY chunks DESC`,
    scopeParams,
  ) : [];
  const num = (value: unknown) => Number(value || 0);
  return {
    scope: isAdmin ? "all" : "own",
    collections: num(totals?.collections),
    sharedCollections: num(totals?.shared_collections),
    documents: num(totals?.documents),
    readyDocuments: num(totals?.ready_documents),
    failedDocuments: num(totals?.failed_documents),
    chunks: num(chunkTotals?.chunks),
    embeddedChunks: num(chunkTotals?.embedded_chunks),
    storedBytes: num(totals?.stored_bytes),
    extractedChars: num(totals?.extracted_chars),
    byFormat: byFormat.map((row) => ({ format: row.format || "unknown", documents: num(row.documents), bytes: num(row.bytes) })),
    embeddingModels: embeddingModels.map((row) => ({ model: row.model, chunks: num(row.chunks) })),
  };
}

/** Replace the per-user share list for a collection (owner/admin enforced by caller). */
export async function setCollectionShares(collectionId: string, actorId: string, identifiers: string[]) {
  const users = (await resolveShareUsers(identifiers)).filter((user) => user.userId !== actorId);
  await withTransaction(async (connection) => {
    await connection.execute("DELETE FROM knowledge_collection_shares WHERE collection_id=?", [collectionId]);
    for (const user of users) {
      await connection.execute(
        "INSERT INTO knowledge_collection_shares (collection_id,user_id,permission,created_by) VALUES (?,?,'read',?) ON CONFLICT (collection_id,user_id) DO NOTHING",
        [collectionId, user.userId, actorId],
      );
    }
  });
  return users;
}

export async function listCollectionShares(collectionId: string) {
  if (!(await hasKnowledgeV2())) return [];
  const found = await rows<{ user_id: string; email: string; display_name: string }>(
    "SELECT u.user_id,u.email,u.display_name FROM knowledge_collection_shares s JOIN app_users u ON u.user_id=s.user_id WHERE s.collection_id=? ORDER BY u.email",
    [collectionId],
  );
  return found.map((row) => ({ userId: row.user_id, email: row.email, displayName: row.display_name }));
}


export type CollectionRecord = {
  id: string;
  name: string;
  description: string;
  allowed_tasks: unknown;
  created_by: string;
  visibility: string;
  created_at: string;
  updated_at: string;
};

/** Load a collection regardless of owner; callers enforce access below. */
export async function loadCollection(collectionId: string): Promise<CollectionRecord | null> {
  const v2 = await hasKnowledgeV2();
  const [row] = await rows<CollectionRecord>(
    `SELECT id,name,description,allowed_tasks,created_by,${v2 ? "visibility" : "'private' AS visibility"},created_at,updated_at
       FROM knowledge_collections WHERE id=? LIMIT 1`,
    [collectionId],
  );
  return row || null;
}

export async function canReadCollection(
  collection: CollectionRecord,
  user: { userId: string; role: string },
): Promise<boolean> {
  if (user.role === "admin" || collection.created_by === user.userId || collection.visibility === "shared") return true;
  if (!(await hasKnowledgeV2())) return false;
  const [share] = await rows<{ user_id: string }>(
    "SELECT user_id FROM knowledge_collection_shares WHERE collection_id=? AND user_id=? LIMIT 1",
    [collection.id, user.userId],
  );
  return Boolean(share);
}

/** Owners manage their collections; admins may manage any (moderation). */
export function canManageCollection(
  collection: CollectionRecord,
  user: { userId: string; role: string },
): boolean {
  return user.role === "admin" || collection.created_by === user.userId;
}
