import { NextRequest, NextResponse } from "next/server";
import { handleGenerate } from "@/lib/generate-route";
import { canonicalDocumentType, documentTypeDefinition } from "@/lib/cbc/document-types";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  const definition = documentTypeDefinition(type);
  if (!definition) return jsonError("Unsupported document type.", 404, "not_found");
  return NextResponse.json({ ...definition, canonicalType: definition.id });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  if (!canonicalDocumentType(type)) return jsonError("Unsupported document type.", 404, "not_found");
  return handleGenerate(request, type);
}
