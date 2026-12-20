import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { retrieveRelevantChunks } from "@/lib/knowledge-search";
import { DOCUMENT_TYPES } from "@/lib/generation";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const schema = z.object({ query: z.string().trim().min(3).max(2000), collectionIds: z.array(z.string().uuid()).min(1).max(10), taskType: z.enum([...DOCUMENT_TYPES, "general"] as const).default("general"), limit: z.number().int().min(1).max(10).default(5) }).strict();

export async function POST(request: NextRequest) {
  let body: z.infer<typeof schema>;
  try { body = schema.parse(await request.json()); }
  catch (error) { return jsonError(error instanceof Error ? error.message : "Invalid knowledge-search request.", 400, "invalid_request"); }
  const key = await authenticateApiKey(request, "knowledge:search");
  if (key instanceof Response) return key;
  try {
    const results = await retrieveRelevantChunks(body.query, body.collectionIds, body.taskType, key.createdBy, body.limit);
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/knowledge/search", success: true });
    return NextResponse.json({ object: "list", data: results.map(({ documentId, collectionId, filename, chunkIndex, text, score, reference }) => ({ documentId, collectionId, filename, chunkIndex, text, score, reference })) }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/knowledge/search", success: false, errorCode: "search_failed" }); } catch { /* Keep the caller-facing error. */ }
    return jsonError("Knowledge search is temporarily unavailable.", 503, "service_unavailable");
  }
}
