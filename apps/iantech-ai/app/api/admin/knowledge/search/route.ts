import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { buildGroundingContext, formatCitations, retrieveRelevantChunks } from "@/lib/knowledge-search";

export const runtime = "nodejs";

const schema = z.object({
  query: z.string().trim().min(3).max(2000),
  collectionIds: z.array(z.string().uuid()).min(1).max(10),
  taskType: z.enum(["scheme", "lesson-plan", "notes", "revision", "examination", "marking-scheme", "report", "school-document", "general"]).default("general"),
  limit: z.number().int().min(1).max(10).default(5),
}).strict();

/**
 * Session-authenticated retrieval preview (Knowledge page tester). Shows
 * exactly which chunks/citations a grounded chat or generation request
 * would receive, scoped to collections the signed-in user can read.
 */
export async function POST(request: NextRequest) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  try {
    const body = schema.parse(await request.json());
    const results = await retrieveRelevantChunks(body.query, body.collectionIds, body.taskType, user.userId, body.limit);
    return NextResponse.json({
      data: results,
      citations: formatCitations(results),
      groundingContext: buildGroundingContext(results),
      retrieval: results.some((result) => result.retrieval === "hybrid") ? "hybrid" : "lexical",
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Knowledge search failed.", 400, "search_failed");
  }
}
