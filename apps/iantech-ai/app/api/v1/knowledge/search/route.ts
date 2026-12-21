import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { formatCitations, retrieveRelevantChunks } from "@/lib/knowledge-search";
import { DOCUMENT_TYPES } from "@/lib/generation";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

/**
 * POST /api/v1/knowledge/search — scope `knowledge:search`.
 * Hybrid (embedding cosine + lexical) ranking when embeddings exist,
 * lexical fallback otherwise. `general` collections match every taskType.
 * Access is scoped to the key owner: own collections, collections shared
 * with everyone, and collections shared with the owner. Results carry
 * structured citations for source attribution in client UIs.
 * CORS: bearer-token API, `Access-Control-Allow-Origin: *`, no credentials
 * (see next.config.mjs and docs/api.md).
 */
const schema = z.object({
  query: z.string().trim().min(3).max(2000),
  collectionIds: z.array(z.string().uuid()).min(1).max(10),
  taskType: z.enum([...DOCUMENT_TYPES, "general"] as const).default("general"),
  limit: z.number().int().min(1).max(10).default(5),
}).strict();

export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}

export async function POST(request: NextRequest) {
  let body: z.infer<typeof schema>;
  try { body = schema.parse(await request.json()); }
  catch (error) { return jsonError(error instanceof Error ? error.message : "Invalid knowledge-search request.", 400, "invalid_request"); }
  const key = await authenticateApiKey(request, "knowledge:search");
  if (key instanceof Response) return key;
  try {
    const results = await retrieveRelevantChunks(body.query, body.collectionIds, body.taskType, key.createdBy, body.limit);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/knowledge/search", success: true });
    return NextResponse.json({
      object: "list",
      retrieval: results.some((result) => result.retrieval === "hybrid") ? "hybrid" : "lexical",
      data: results.map((result) => ({
        documentId: result.documentId,
        collectionId: result.collectionId,
        collectionName: result.collectionName,
        filename: result.filename,
        chunkIndex: result.chunkIndex,
        text: result.text,
        score: result.score,
        lexicalScore: result.lexicalScore,
        semanticScore: result.semanticScore,
        retrieval: result.retrieval,
        reference: result.reference,
        citation: result.citation,
      })),
      citations: formatCitations(results),
    }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/knowledge/search", success: false, errorCode: "search_failed" }); } catch { /* Keep the caller-facing error. */ }
    return jsonError("Knowledge search is temporarily unavailable.", 503, "service_unavailable");
  }
}
