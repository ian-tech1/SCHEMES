import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { apiKeyHistory } from "@/lib/key-service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const paramsSchema = z.object({ id: z.string().uuid() });

/** Per-key request history: totals, error rate, latency, recent events. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = paramsSchema.parse(await params);
    const limit = Number(request.nextUrl.searchParams.get("limit") || 50);
    const history = await apiKeyHistory(id, Number.isFinite(limit) ? limit : 50);
    return NextResponse.json({ data: history }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Key history is unavailable.", 400, "invalid_request");
  }
}
