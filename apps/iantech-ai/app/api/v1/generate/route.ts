import { NextRequest, NextResponse } from "next/server";
import { handleGenerate } from "@/lib/generate-route";
import { publicDocumentTypeCatalogue } from "@/lib/cbc/document-types";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Public catalogue of generatable document types (no curriculum content). */
export async function GET() {
  return NextResponse.json(
    { object: "list", data: publicDocumentTypeCatalogue() },
    { headers: { "cache-control": "public, max-age=300" } },
  );
}

export async function POST(request: NextRequest) {
  return handleGenerate(request);
}
