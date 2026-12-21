import { NextResponse, type NextRequest } from "next/server";
import { estimateTokenReservation, recordUsage } from "@/lib/api-auth";
import { GenerationInputSchema, generateDocument } from "@/lib/generation";
import { rows } from "@/lib/db";
import { estimateCostUsd } from "@/lib/usage";
import { errorStatus, jsonError } from "@/lib/http";
import { insertDocument } from "@/lib/cbc/documents";
import { DOCUMENTS_SCOPE, EDUCATION_SCOPES, authenticateAnyScope } from "@/lib/cbc/scope";
import { EXPORT_FORMATS } from "@/lib/export/types";
import { withIdempotency } from "@/lib/idempotency";

export type HandleGenerateOptions = {
  /** Endpoint recorded in usage_events (defaults to the legacy paths). */
  endpoint?: string;
  /** Accepted API-key scopes, tried in order. */
  scopes?: readonly string[];
};

/**
 * Shared structured-generation handler for:
 *  - POST /api/v1/generate[/{type}]            (generate:documents)
 *  - POST /api/v1/education/generate           (education:generate | generate:documents)
 *  - POST /api/v1/documents/generate           (education:generate | generate:documents)
 * Schemes calls the education/documents variants server-to-server and gets a
 * structured document: sections, CBC metadata, validation report,
 * teacher-to-confirm items and export links.
 */
export async function handleGenerate(request: NextRequest, forcedType?: string, options: HandleGenerateOptions = {}) {
  return withIdempotency(request, options.endpoint ?? "/api/v1/generate", () => handleGenerateInner(request, forcedType, options));
}
async function handleGenerateInner(
  request: NextRequest,
  forcedType?: string,
  options: HandleGenerateOptions = {},
) {
  let raw: Record<string, unknown>;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > 256_000) return jsonError("Request body is too large.", 413, "request_too_large");
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Invalid generation request.", 400, "invalid_request");
  }
  const parsed = GenerationInputSchema.safeParse(forcedType ? { ...raw, type: forcedType } : raw);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; ").slice(0, 500),
      400, "invalid_request",
    );
  }
  const validated = parsed.data;
  const scopes = options.scopes ?? [DOCUMENTS_SCOPE];
  const key = await authenticateAnyScope(
    request, scopes, estimateTokenReservation(validated, validated.maxTokens ?? 3500),
  );
  if (key instanceof Response) return key;
  const endpoint = options.endpoint ?? (forcedType ? `/api/v1/generate/${forcedType}` : "/api/v1/generate");

  let profileHasCollections = false;
  if (validated.profileId) {
    const [profile] = await rows<{ collection_ids: string | string[] }>(
      "SELECT collection_ids FROM instruction_profiles WHERE id=? AND created_by=? LIMIT 1",
      [validated.profileId, key.createdBy],
    );
    try {
      const ids = Array.isArray(profile?.collection_ids) ? profile.collection_ids : JSON.parse(profile?.collection_ids || "[]");
      profileHasCollections = Array.isArray(ids) && ids.length > 0;
    } catch { profileHasCollections = false; }
  }
  if ((validated.collectionIds?.length || profileHasCollections)
    && !key.permissions.includes("knowledge:search") && !key.permissions.includes("*")) {
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint, success: false, errorCode: "permission_denied" });
    return jsonError("This key is not permitted to retrieve knowledge collections.", 403, "permission_denied");
  }

  try {
    const result = await generateDocument(validated, key.createdBy);
    const id = await insertDocument({
      title: result.document.title,
      documentType: result.document.documentType,
      document: result.document as unknown as Record<string, unknown>,
      provider: result.provider,
      model: result.model,
      apiKeyId: key.id,
      ownerId: key.createdBy,
      folder: validated.folder ?? null,
      tags: validated.tags ?? [],
      source: endpoint.includes("education") ? "education-api" : "api",
    });
    const cost = estimateCostUsd(result.model, result.usage.promptTokens, result.usage.completionTokens);
    await recordUsage({
      requestId: key.requestId, keyId: key.id, userId: key.createdBy, provider: result.provider,
      model: result.model, endpoint, promptTokens: result.usage.promptTokens,
      completionTokens: result.usage.completionTokens, estimatedCostUsd: cost, success: true,
    });
    return NextResponse.json(
      {
        id,
        object: "document",
        created: Math.floor(Date.now() / 1000),
        version: 1,
        ...result.document,
        provider: result.provider,
        model: result.model,
        usage: { ...result.usage, estimatedCostUsd: cost },
        links: {
          self: `/api/v1/documents/${id}`,
          export: Object.fromEntries(
            EXPORT_FORMATS.map((format) => [format, `/api/v1/documents/${id}/export?format=${format}`]),
          ),
        },
      },
      { status: 201, headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
    );
  } catch (error) {
    const status = errorStatus(error);
    const code = status >= 500 ? "generation_failed" : "invalid_request";
    try {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint, success: false, errorCode: code });
    } catch { /* Retain the generation error. */ }
    return jsonError(error instanceof Error ? error.message : "Generation failed.", status, code, { "x-request-id": key.requestId });
  }
}

export { EDUCATION_SCOPES };
