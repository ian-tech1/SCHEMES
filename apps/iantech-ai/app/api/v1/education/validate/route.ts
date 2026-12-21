import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordUsage } from "@/lib/api-auth";
import { jsonError } from "@/lib/http";
import { documentTypeDefinition } from "@/lib/cbc/document-types";
import { CbcContextSchema, StructuredDocumentSchema, resolveCbcContext } from "@/lib/cbc/schema";
import { validateDocument } from "@/lib/cbc/validate";
import { EDUCATION_SCOPES, authenticateAnyScope } from "@/lib/cbc/scope";

export const runtime = "nodejs";

const BodySchema = z.object({
  type: z.string().min(1).max(64),
  document: StructuredDocumentSchema,
  context: CbcContextSchema.optional(),
}).strict();

/** Structural validation without AI generation (marks/lessons/sections). */
export async function POST(request: NextRequest) {
  const key = await authenticateAnyScope(request, EDUCATION_SCOPES);
  if (key instanceof Response) return key;
  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch (error) {
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/education/validate", success: false, errorCode: "invalid_request" }).catch(() => {});
    return jsonError(error instanceof Error ? error.message.slice(0, 500) : "Invalid validation request.", 400, "invalid_request");
  }
  const definition = documentTypeDefinition(body.type);
  if (!definition) return jsonError("Unsupported document type.", 404, "not_found");
  const context = resolveCbcContext({ ...(body.context ?? {}), type: body.type } as never);
  const validation = validateDocument(body.document, definition, context);
  await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint: "/api/v1/education/validate", success: true });
  return NextResponse.json(
    { object: "validation", documentType: definition.id, validation },
    { headers: { "cache-control": "no-store", "x-request-id": key.requestId } },
  );
}
