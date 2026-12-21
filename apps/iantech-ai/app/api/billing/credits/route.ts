import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { creditBalance, grantCredits, listCredits } from "@/lib/billing/service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

const schema = z.object({
  deltaTokens: z.number().int().refine((value) => value !== 0, "deltaTokens must be non-zero"),
  reason: z.string().trim().min(1).max(120).default("Manual adjustment"),
  applicationId: z.string().uuid().nullable().optional(),
}).strict();

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const [balance, entries] = await Promise.all([
      creditBalance(user.userId),
      listCredits(user.userId),
    ]);
    return NextResponse.json(
      { data: { balanceTokens: balance, entries } },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return jsonError("Credits are temporarily unavailable.", 503, "service_unavailable");
  }
}

/** Grant (positive) or adjust (negative) token credits. Append-only ledger. */
export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const body = schema.parse(await request.json());
    const result = await grantCredits({ ...body, userId: user.userId, actor: user.userId });
    return NextResponse.json({ data: result }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Credit adjustment failed.", 400, "invalid_request");
  }
}
