import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { discoverProviderModels } from "@/lib/provider";
import { getProviderConfig, syncDiscoveredModels } from "@/lib/provider-settings";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { adminError, discoverSchema, providerParamsSchema } from "../../schema";

export const runtime = "nodejs";
export const maxDuration = 60;

/** List models from the upstream; optionally sync metadata / enable them. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = providerParamsSchema.parse(await params);
    const body = discoverSchema.parse(await request.json().catch(() => ({})));
    const config = await getProviderConfig(id);
    const models = await discoverProviderModels(config);
    let synced = 0;
    let enabled = 0;
    if (body.sync || body.enable) {
      ({ synced, enabled } = await syncDiscoveredModels(config, models, { enable: body.enable }));
    }
    await audit("provider.models_discovered", user.userId, "provider", String(id), { found: models.length, synced, enabled });
    return NextResponse.json(
      { data: { models, found: models.length, synced, enabled } },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    const { message, status } = adminError(error, "Model discovery failed.");
    return jsonError(message, status >= 400 && status < 600 ? status : 502, "provider_error");
  }
}
