import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { testProviderConnection } from "@/lib/provider";
import { getProviderConfig } from "@/lib/provider-settings";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { adminError, providerParamsSchema, testProviderSchema } from "../../schema";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Real upstream probe; result reports ok/latency or the honest upstream error. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = providerParamsSchema.parse(await params);
    const body = testProviderSchema.parse(await request.json().catch(() => ({})));
    const config = await getProviderConfig(id);
    const result = await testProviderConnection(config, { probe: body.probe, model: body.model });
    await audit("provider.tested", user.userId, "provider", String(id), { probe: body.probe, ok: result.ok, latencyMs: result.latencyMs });
    return NextResponse.json({ data: result }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const { message, status } = adminError(error, "Could not test provider.");
    return jsonError(message, status, "invalid_request");
  }
}
