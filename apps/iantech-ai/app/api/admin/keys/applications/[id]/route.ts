import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { deleteApplication, updateApplication } from "@/lib/key-service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const paramsSchema = z.object({ id: z.string().uuid() });

const patchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  slug: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(1000).optional(),
  homepageUrl: z.string().max(500).optional(),
  status: z.enum(["active", "disabled"]).optional(),
}).strict();

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = paramsSchema.parse(await params);
    const body = patchSchema.parse(await request.json());
    const updated = await updateApplication(id, body, user.userId);
    return NextResponse.json({ data: updated }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Application update failed.", 400, "invalid_request");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = paramsSchema.parse(await params);
    await deleteApplication(id, user.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Application deletion failed.", 400, "invalid_request");
  }
}
