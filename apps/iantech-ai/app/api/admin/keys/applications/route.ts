import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { createApplication, listApplications } from "@/lib/key-service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

const schema = z.object({
  name: z.string().trim().min(1).max(160),
  slug: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(1000).optional(),
  homepageUrl: z.string().max(500).optional(),
  status: z.enum(["active", "disabled"]).optional(),
}).strict();

/** Registered external applications (e.g. Schemes) that consume API keys. */
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    return NextResponse.json({ data: await listApplications() }, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("Applications are temporarily unavailable.", 503, "service_unavailable");
  }
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const body = schema.parse(await request.json());
    const created = await createApplication(body, user.userId);
    return NextResponse.json({ data: created }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Invalid application request.", 400, "invalid_request");
  }
}
