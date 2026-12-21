import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { listInvoices, listPayments } from "@/lib/billing/service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const [invoices, payments] = await Promise.all([
      listInvoices(user.userId),
      listPayments(user.userId),
    ]);
    return NextResponse.json({ data: { invoices, payments } }, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("Invoices are temporarily unavailable.", 503, "service_unavailable");
  }
}
