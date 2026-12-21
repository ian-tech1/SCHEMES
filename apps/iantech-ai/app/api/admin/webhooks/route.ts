import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { execute, rows } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { createEndpoint, deliver } from "@/lib/webhooks";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request); if (isResponse(user)) return user;
  try {
    const endpoints = await rows("SELECT id,url,events,enabled,created_at FROM webhook_endpoints ORDER BY id DESC");
    const deliveries = await rows("SELECT id,endpoint_id,event,status,attempts,last_status,last_error,created_at,delivered_at FROM webhook_deliveries ORDER BY id DESC LIMIT 50");
    return NextResponse.json({ data: { endpoints, deliveries } });
  } catch { return NextResponse.json({ data: { endpoints: [], deliveries: [] }, note: "Apply migration 0007 to enable webhooks." }); }
}
const schema = z.object({ url: z.string().url(), events: z.array(z.string()).default([]) });
export async function POST(request: NextRequest) {
  const user = await requireAdmin(request); if (isResponse(user)) return user;
  try {
    const body = schema.parse(await request.json());
    if (!body.url.startsWith("https://")) return jsonError("Webhook URL must be https.", 400, "invalid_request");
    const created = await createEndpoint(Number(user.userId) || null, body.url, body.events);
    return NextResponse.json({ data: { id: created.id, secret: created.secret, note: "Store this secret now; only its hash is kept. Verify x-itai-signature as HMAC-SHA256 over the raw body using sha256(secret) hex as key." } }, { status: 201 });
  } catch (e) { return jsonError(e instanceof Error ? e.message : "Failed.", 400, "invalid_request"); }
}
export async function PATCH(request: NextRequest) {
  const user = await requireAdmin(request); if (isResponse(user)) return user;
  const body = await request.json().catch(() => ({})) as { id?: number; action?: string; enabled?: boolean };
  if (!body.id) return jsonError("id required.", 400, "invalid_request");
  if (body.action === "test") {
    const [ep] = await rows<{ id: number; url: string; secret_hash: string }>("SELECT id,url,secret_hash FROM webhook_endpoints WHERE id=?", [body.id]);
    if (!ep) return jsonError("Not found.", 404, "not_found");
    return NextResponse.json({ data: await deliver(ep, "webhook.test", { message: "IAN TECH AI webhook test" }) });
  }
  await execute("UPDATE webhook_endpoints SET enabled=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [body.enabled !== false, body.id]);
  return NextResponse.json({ data: { id: body.id, enabled: body.enabled !== false } });
}
export async function DELETE(request: NextRequest) {
  const user = await requireAdmin(request); if (isResponse(user)) return user;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("id required.", 400, "invalid_request");
  await execute("DELETE FROM webhook_endpoints WHERE id=?", [Number(id)]);
  return NextResponse.json({ data: { deleted: Number(id) } });
}
