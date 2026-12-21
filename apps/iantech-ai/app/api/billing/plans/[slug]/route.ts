import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { updatePlan } from "@/lib/billing/service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const paramsSchema = z.object({ slug: z.string().min(1).max(40) });

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(1000).optional(),
  monthlyPriceUsdCents: z.number().int().min(0).max(10000000).optional(),
  monthlyPriceKesCents: z.number().int().min(0).max(1000000000).optional(),
  requestsPerDay: z.number().int().min(1).max(10000000).optional(),
  tokensPerMonth: z.number().int().min(1).max(10000000000).optional(),
  requestsPerMinute: z.number().int().min(1).max(100000).nullable().optional(),
  overageUsdCentsPer1kTokens: z.number().int().min(0).max(100000).optional(),
  features: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
}).strict();

/** Admin-configurable plan pricing and quotas. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { slug } = paramsSchema.parse(await params);
    const body = patchSchema.parse(await request.json());
    const plan = await updatePlan(slug, body, user.userId);
    return NextResponse.json({ data: plan }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Plan update failed.", 400, "invalid_request");
  }
}
