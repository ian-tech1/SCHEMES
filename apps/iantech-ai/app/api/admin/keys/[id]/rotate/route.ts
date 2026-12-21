import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { rotateApiKey } from "@/lib/key-service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const paramsSchema = z.object({ id: z.string().uuid() });

/** Rotate/regenerate the secret in place. The old secret stops working now. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const { id } = paramsSchema.parse(await params);
    const rotated = await rotateApiKey(id, user.userId);
    return NextResponse.json(
      { data: rotated, warning: "Copy this secret now. It will not be shown again. The previous secret no longer works." },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Key rotation failed.", 400, "invalid_request");
  }
}
