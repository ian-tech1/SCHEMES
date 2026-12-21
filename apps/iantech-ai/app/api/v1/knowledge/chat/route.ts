import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey, estimateTokenReservation, recordUsage } from "@/lib/api-auth";
import { completeChat } from "@/lib/provider";
import { estimateCostUsd } from "@/lib/usage";
import { jsonError } from "@/lib/http";
import { buildGroundingContext, formatCitations, retrieveRelevantChunks } from "@/lib/knowledge-search";
import { DOCUMENT_TYPES } from "@/lib/generation";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * POST /api/v1/knowledge/chat — document-grounded chat.
 * Requires BOTH `knowledge:search` and `chat:completions` scopes.
 * Retrieves cited chunks first; when nothing relevant is found the model is
 * told the sources do not cover the question (no invented citations), and
 * the response always includes structured `citations` + `sources`.
 * Non-streaming; use /api/v1/chat/completions with collection_ids for SSE.
 */
const schema = z.object({
  query: z.string().trim().min(3).max(4000),
  collectionIds: z.array(z.string().uuid()).min(1).max(10),
  taskType: z.enum([...DOCUMENT_TYPES, "general"] as const).default("general"),
  limit: z.number().int().min(1).max(10).default(6),
  model: z.string().max(160).optional(),
  provider_id: z.number().int().positive().optional(),
  max_tokens: z.number().int().min(1).max(8192).optional(),
  temperature: z.number().min(0).max(2).optional(),
}).strict();

export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}

export async function POST(request: NextRequest) {
  let body: z.infer<typeof schema>;
  try { body = schema.parse(await request.json()); }
  catch (error) { return jsonError(error instanceof Error ? error.message : "Invalid knowledge-chat request.", 400, "invalid_request"); }
  const key = await authenticateApiKey(request, "knowledge:search", estimateTokenReservation(body.query, body.max_tokens ?? 1600));
  if (key instanceof Response) return key;
  if (!key.permissions.includes("chat:completions") && !key.permissions.includes("*")) {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/knowledge/chat", success: false, errorCode: "permission_denied" }); } catch { /* Preserve the denial. */ }
    return jsonError("This key also needs the chat:completions scope for document chat.", 403, "permission_denied");
  }
  try {
    const results = await retrieveRelevantChunks(body.query, body.collectionIds, body.taskType, key.createdBy, body.limit);
    const grounding = buildGroundingContext(results);
    const system = results.length
      ? `You answer questions using the retrieved source material below.\n\n${grounding}`
      : "You answer questions about the user's documents. No relevant source material was retrieved for this question: say clearly that the selected collections do not appear to cover it, do not invent document facts or citations, and suggest what document would help.";
    const output = await completeChat({
      messages: [
        { role: "system", content: system },
        { role: "user", content: body.query },
      ],
      model: body.model,
      providerId: body.provider_id,
      temperature: body.temperature ?? 0.3,
      maxTokens: body.max_tokens ?? 1600,
    });
    if (!("result" in output)) throw new Error("Unexpected streaming provider response.");
    const cost = estimateCostUsd(output.result.model, output.result.promptTokens, output.result.completionTokens);
    await recordUsage({
      requestId: key.requestId, keyId: key.id, userId: key.createdBy,
      provider: output.result.provider, model: output.result.model,
      endpoint: "/api/v1/knowledge/chat",
      promptTokens: output.result.promptTokens, completionTokens: output.result.completionTokens,
      estimatedCostUsd: cost, success: true,
    });
    const citations = formatCitations(results);
    return NextResponse.json({
      id: output.result.id,
      object: "knowledge.chat.completion",
      provider: output.result.provider,
      model: output.result.model,
      answer: output.result.content,
      choices: [{ index: 0, message: { role: "assistant", content: output.result.content }, finish_reason: output.result.finishReason }],
      citations,
      sources: citations.map((citation) => ({ title: citation.title, reference: citation.reference })),
      retrieval: results.some((result) => result.retrieval === "hybrid") ? "hybrid" : "lexical",
      grounded: results.length > 0,
      usage: {
        prompt_tokens: output.result.promptTokens,
        completion_tokens: output.result.completionTokens,
        total_tokens: output.result.promptTokens + output.result.completionTokens,
        estimated_cost_usd: cost,
      },
    }, { headers: { "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch (error) {
    const status = Number((error as { status?: number })?.status) || 502;
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/knowledge/chat", success: false, errorCode: "knowledge_chat_failed" }); } catch { /* Do not mask the failure. */ }
    return jsonError(error instanceof Error ? error.message : "Document chat failed.", status, "provider_error", { "x-request-id": key.requestId });
  }
}
