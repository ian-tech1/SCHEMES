import { NextRequest } from "next/server";
import { handleGenerate } from "@/lib/generate-route";
import { EDUCATION_SCOPES } from "@/lib/cbc/scope";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * Structured document generation under the documents resource (Schemes).
 * Static segment: takes precedence over /api/v1/documents/[id], whose ids
 * are UUIDs, so there is no routing conflict.
 */
export async function POST(request: NextRequest) {
  return handleGenerate(request, undefined, {
    endpoint: "/api/v1/documents/generate",
    scopes: EDUCATION_SCOPES,
  });
}
