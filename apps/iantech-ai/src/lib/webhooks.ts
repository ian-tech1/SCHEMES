import { createHmac, randomBytes } from "node:crypto";
import { execute, rows } from "@/lib/db";
import { hashValue } from "@/lib/idempotency";
export const signPayload = (secret: string, body: string) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
export async function createEndpoint(ownerId: number | null, url: string, events: string[]) {
  const secret = "whsec_" + randomBytes(24).toString("base64url");
  const [row] = await rows<{ id: number }>(
    "INSERT INTO webhook_endpoints (owner_id,url,secret_hash,events) VALUES (?,?,?,?::jsonb) RETURNING id",
    [ownerId, url, hashValue(secret), JSON.stringify(events)]);
  return { id: row.id, secret }; // secret shown once; only hash stored. Signing uses hash as key material note in docs.
}
export async function deliver(endpoint: { id: number; url: string; secret_hash: string }, event: string, payload: unknown, maxAttempts = 3) {
  const body = JSON.stringify({ event, data: payload, sentAt: new Date().toISOString() });
  const [log] = await rows<{ id: number }>(
    "INSERT INTO webhook_deliveries (endpoint_id,event,payload) VALUES (?,?,?::jsonb) RETURNING id",
    [endpoint.id, event, body]);
  let lastError = ""; let lastStatus: number | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(endpoint.url, { method: "POST", headers: { "content-type": "application/json", "x-itai-event": event, "x-itai-signature": signPayload(endpoint.secret_hash, body) }, body, signal: AbortSignal.timeout(8000) });
      lastStatus = res.status;
      if (res.ok) {
        await execute("UPDATE webhook_deliveries SET status='delivered',attempts=?,last_status=?,delivered_at=CURRENT_TIMESTAMP WHERE id=?", [attempt, lastStatus, log.id]);
        return { delivered: true, attempts: attempt, status: lastStatus };
      }
      lastError = `HTTP ${res.status}`;
    } catch (e) { lastError = e instanceof Error ? e.message : "delivery failed"; }
    if (attempt < maxAttempts) await new Promise((r) => setTimeout(r, attempt * 500));
  }
  await execute("UPDATE webhook_deliveries SET status='failed',attempts=?,last_status=?,last_error=?,next_retry_at=CURRENT_TIMESTAMP+INTERVAL '1 hour' WHERE id=?", [maxAttempts, lastStatus, lastError.slice(0, 500), log.id]);
  return { delivered: false, attempts: maxAttempts, status: lastStatus, error: lastError };
}
export async function emitEvent(event: string, payload: unknown) {
  try {
    const endpoints = await rows<{ id: number; url: string; secret_hash: string; events: string[] }>(
      "SELECT id,url,secret_hash,events FROM webhook_endpoints WHERE enabled=TRUE");
    const targets = endpoints.filter((e) => !e.events?.length || e.events.includes(event) || e.events.includes("*"));
    return Promise.all(targets.map((t) => deliver(t, event, payload)));
  } catch { return []; } // pre-migration
}
