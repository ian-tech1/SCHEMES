import { NextResponse } from "next/server";
import { publicDocumentTypeCatalogue } from "@/lib/cbc/document-types";
import { EDUCATION_SCOPE, DOCUMENTS_SCOPE } from "@/lib/cbc/scope";

export const runtime = "nodejs";

/** Document-type catalogue for Schemes integration (public, no curriculum data). */
export async function GET() {
  return NextResponse.json(
    {
      object: "list",
      scopes: [EDUCATION_SCOPE, DOCUMENTS_SCOPE],
      generateEndpoint: "/api/v1/education/generate",
      documentsEndpoint: "/api/v1/documents/generate",
      data: publicDocumentTypeCatalogue(),
    },
    { headers: { "cache-control": "public, max-age=300" } },
  );
}
