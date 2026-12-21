import { NextRequest } from "next/server";
import { handleGenerate } from "@/lib/generate-route";
import { EDUCATION_SCOPES } from "@/lib/cbc/scope";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * Schemes server-to-server CBC document generation.
 * Auth: ITAI_ key with scope education:generate (generate:documents also
 * accepted until the key-service allow-list gains the education scope).
 * Body: GenerationInput (type + CBC fields). Response: structured document
 * with sections, metadata, validation report, teacherConfirm and links.
 */
export async function POST(request: NextRequest) {
  return handleGenerate(request, undefined, {
    endpoint: "/api/v1/education/generate",
    scopes: EDUCATION_SCOPES,
  });
}
