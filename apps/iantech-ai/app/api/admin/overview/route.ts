import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, isResponse } from "@/lib/auth";
import { dashboardStats } from "@/lib/usage";
import { providerHealth } from "@/lib/provider";
import { rows } from "@/lib/db";

export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const [stats, health, knowledge] = await Promise.all([dashboardStats(), providerHealth(), rows<{ collections: number; documents: number }>("SELECT (SELECT COUNT(*) FROM knowledge_collections) AS collections,(SELECT COUNT(*) FROM knowledge_documents WHERE status='ready') AS documents")]);
    return NextResponse.json({ ...stats, providerHealth: health, knowledge: { collections: Number(knowledge[0]?.collections || 0), documents: Number(knowledge[0]?.documents || 0) } }, { headers: { "cache-control": "no-store" } });
  } catch { return NextResponse.json({ error: { message: "Dashboard data is temporarily unavailable.", code: "dashboard_unavailable" } }, { status: 503 }); }
}
