import { rows } from "@/lib/db";

type Candidate = { document_id: string; filename: string; chunk_index: number; chunk_text: string; collection_id: string };

export async function retrieveRelevantChunks(query: string, collectionIds: string[], taskType: string, ownerId: string, limit = 6) {
  const ids = [...new Set(collectionIds)].slice(0, 10);
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const candidates = await rows<Candidate>(`SELECT d.id AS document_id,d.filename,k.chunk_index,k.chunk_text,d.collection_id FROM knowledge_chunks k JOIN knowledge_documents d ON d.id=k.document_id JOIN knowledge_collections c ON c.id=d.collection_id WHERE d.status='ready' AND c.created_by=? AND c.id IN (${placeholders}) AND c.allowed_tasks @> jsonb_build_array(?::text)::jsonb ORDER BY d.created_at DESC,k.chunk_index ASC LIMIT 400`, [ownerId, ...ids, taskType]);
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])].slice(0, 24);
  const ranked = candidates.map((row) => {
    const text = row.chunk_text.toLowerCase(); let score = 0;
    for (const term of terms) { const matches = text.split(term).length - 1; if (matches) score += Math.min(matches, 4) * (term.length > 5 ? 1.5 : 1); }
    return { ...row, score };
  }).filter((row) => row.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
  return ranked.map((row) => ({ documentId: row.document_id, collectionId: row.collection_id, filename: row.filename, chunkIndex: Number(row.chunk_index), text: row.chunk_text, score: row.score, reference: `${row.filename} (chunk ${Number(row.chunk_index) + 1})` }));
}
