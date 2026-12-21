import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { billingOverview } from "@/lib/billing/service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

/** Everything the billing page needs in one admin-authenticated read. */
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    return NextResponse.json(
      { data: await billingOverview(user.userId) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return jsonError("Billing data is temporarily unavailable.", 503, "service_unavailable");
  }
}
