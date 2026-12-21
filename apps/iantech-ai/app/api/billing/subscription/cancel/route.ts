import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { cancelSubscription } from "@/lib/billing/service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const schema = z.object({ immediate: z.boolean().optional() }).strict();

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const raw = await request.text();
    const body = raw ? schema.parse(JSON.parse(raw)) : {};
    const subscription = await cancelSubscription(user.userId, user.userId, Boolean(body.immediate));
    return NextResponse.json({ data: { subscription } }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Cancellation failed.", 400, "invalid_request");
  }
}
