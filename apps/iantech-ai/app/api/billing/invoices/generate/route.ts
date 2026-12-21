import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { generateUsageInvoice } from "@/lib/billing/service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

const schema = z.object({
  periodStart: z.string().datetime().optional(),
  periodEnd: z.string().datetime().optional(),
  applicationId: z.string().uuid().nullable().optional(),
  currency: z.enum(["USD", "KES"]).optional(),
}).strict();

/**
 * Generate a usage-based invoice from real usage_events.
 * Defaults to the current calendar month to date.
 */
export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const raw = await request.text();
    const body = raw ? schema.parse(JSON.parse(raw)) : {};
    const now = new Date();
    const periodStart = body.periodStart
      ? new Date(body.periodStart)
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const periodEnd = body.periodEnd ? new Date(body.periodEnd) : now;
    const result = await generateUsageInvoice({
      userId: user.userId,
      applicationId: body.applicationId || null,
      periodStart,
      periodEnd,
      currency: body.currency,
      actor: user.userId,
    });
    return NextResponse.json({ data: result }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Invoice generation failed.", 400, "invalid_request");
  }
}
