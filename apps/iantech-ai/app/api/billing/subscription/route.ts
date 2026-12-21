import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { currentSubscription, getPlan, subscribe } from "@/lib/billing/service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

const schema = z.object({
  planSlug: z.string().min(1).max(40),
  applicationId: z.string().uuid().nullable().optional(),
  currency: z.enum(["USD", "KES"]).optional(),
  /** Admin-only manual activation (e.g. paid offline); invoice stays open. */
  activateManually: z.boolean().optional(),
}).strict();

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const subscription = await currentSubscription(user.userId);
    const plan = subscription ? await getPlan(subscription.plan_slug) : null;
    return NextResponse.json({ data: { subscription, plan } }, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("Subscription data is temporarily unavailable.", 503, "service_unavailable");
  }
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const body = schema.parse(await request.json());
    const result = await subscribe({ ...body, userId: user.userId, actor: user.userId });
    return NextResponse.json({ data: result }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Subscription failed.", 400, "invalid_request");
  }
}
