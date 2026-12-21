import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { discoverProviderModels, testProviderConnection } from "@/lib/provider";
import { transientProviderConfig } from "@/lib/provider-settings";
import { jsonError } from "@/lib/http";
import { adminError, saveProviderSchema } from "../schema";

export const runtime = "nodejs";
export const maxDuration = 60;

const schema = saveProviderSchema.extend({
  probe: z.enum(["models", "chat"]).default("models"),
  discover: z.boolean().default(false),
}).strict();

/**
 * Test (and optionally discover models for) an unsaved provider configuration.
 * The supplied key is used for this probe only and is not stored.
 */
export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const body = schema.parse(await request.json());
    const config = transientProviderConfig(body);
    const result = await testProviderConnection(config, { probe: body.probe, model: body.defaultModel, record: false });
    let models;
    if (result.ok && body.discover) {
      models = await discoverProviderModels(config).catch(() => undefined);
    }
    return NextResponse.json({ data: { ...result, ...(models ? { models } : {}) } }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const { message, status } = adminError(error, "Could not test provider configuration.");
    return jsonError(message, status, "invalid_request");
  }
}
