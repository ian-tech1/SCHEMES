import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { listPlans } from "@/lib/billing/service";
import { paymentReadiness } from "@/lib/billing/payments";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    return NextResponse.json(
      { data: await listPlans(true), providers: paymentReadiness() },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return jsonError("Billing plans are temporarily unavailable.", 503, "service_unavailable");
  }
}
