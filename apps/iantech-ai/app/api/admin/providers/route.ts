import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { providerList, saveProvider } from "@/lib/provider-settings";
import { jsonError } from "@/lib/http";
import { adminError, saveProviderSchema } from "./schema";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    return NextResponse.json({ data: await providerList() }, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("Provider settings are temporarily unavailable.", 503, "service_unavailable");
  }
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const body = saveProviderSchema.parse(await request.json());
    const { id } = await saveProvider(body, user.userId);
    return NextResponse.json(
      { ok: true, id, message: "Provider saved. Its credential is encrypted and will not be returned." },
      { status: 201, headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    const { message, status } = adminError(error, "Invalid provider configuration.");
    return jsonError(message, status, "invalid_request");
  }
}
