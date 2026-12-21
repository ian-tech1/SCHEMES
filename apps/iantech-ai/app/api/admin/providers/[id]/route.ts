import { NextRequest, NextResponse } from "next/server";
import { isResponse, requireAdmin } from "@/lib/auth";
import { providerList, removeProvider, updateProvider } from "@/lib/provider-settings";
import { jsonError } from "@/lib/http";
import { adminError, providerParamsSchema, updateProviderSchema } from "../schema";

export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = providerParamsSchema.parse(await params);
    const provider = (await providerList()).find((entry) => entry.id === id);
    if (!provider) return jsonError("Provider configuration not found.", 404, "not_found");
    return NextResponse.json({ data: provider }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const { message, status } = adminError(error, "Could not load provider.");
    return jsonError(message, status, "invalid_request");
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = providerParamsSchema.parse(await params);
    const body = updateProviderSchema.parse(await request.json());
    await updateProvider(id, body, user.userId);
    return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const { message, status } = adminError(error, "Could not update provider.");
    return jsonError(message, status, "invalid_request");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = providerParamsSchema.parse(await params);
    await removeProvider(id, user.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const { message, status } = adminError(error, "Could not remove provider.");
    return jsonError(message, status, "invalid_request");
  }
}
