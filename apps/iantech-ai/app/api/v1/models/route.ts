import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey } from "@/lib/api-auth";
import { listConfiguredModels } from "@/lib/provider";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  const key = await authenticateApiKey(request, "models:read");
  if (key instanceof Response) return key;
  try { const models = await listConfiguredModels(); return NextResponse.json({ object:"list", data:models }, { headers:{"cache-control":"no-store"} }); }
  catch { return jsonError("Model catalog is currently unavailable.",503,"service_unavailable"); }
}
