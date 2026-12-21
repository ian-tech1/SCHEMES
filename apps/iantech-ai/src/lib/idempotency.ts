import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { execute, rows } from "@/lib/db";
export const hashValue = (v: string) => createHash("sha256").update(v).digest("hex");
/**
 * Replay-safe POST wrapper. With an Idempotency-Key header, the first 2xx
 * JSON response is stored 24h; replays with the same key+body return it
 * (header Idempotency-Replayed: true), same key+different body -> 409.
 * Without the header, or pre-migration, behaviour is unchanged.
 */
export async function withIdempotency(request: Request, scope: string, handler: () => Promise<Response>): Promise<Response> {
  const key = request.headers.get("idempotency-key")?.trim();
  if (!key) return handler();
  if (key.length > 200) return NextResponse.json({ error: { message: "Idempotency-Key too long.", code: "invalid_request" } }, { status: 400 });
  const auth = request.headers.get("authorization") || request.headers.get("cookie") || "";
  const fullScope = `${scope}:${hashValue(auth).slice(0, 16)}`;
  const keyHash = hashValue(key);
  let bodyText = "";
  try { bodyText = await request.clone().text(); } catch { /* handler will error */ }
  const requestHash = hashValue(bodyText);
  try {
    const [existing] = await rows<{ request_hash: string; status: string; response_status: number | null; response_body: unknown }>(
      "SELECT request_hash,status,response_status,response_body FROM idempotency_keys WHERE scope=? AND key_hash=? AND expires_at>CURRENT_TIMESTAMP", [fullScope, keyHash]);
    if (existing) {
      if (existing.request_hash !== requestHash) return NextResponse.json({ error: { message: "Idempotency-Key was already used with a different request body.", code: "idempotency_conflict" } }, { status: 409 });
      if (existing.status === "completed" && existing.response_body != null)
        return NextResponse.json(existing.response_body as object, { status: existing.response_status || 200, headers: { "idempotency-replayed": "true", "cache-control": "no-store" } });
      return NextResponse.json({ error: { message: "A request with this Idempotency-Key is still in progress.", code: "idempotency_in_progress" } }, { status: 409 });
    }
    await execute("INSERT INTO idempotency_keys (scope,key_hash,request_hash) VALUES (?,?,?) ON CONFLICT (scope,key_hash) DO UPDATE SET request_hash=EXCLUDED.request_hash,status='in_progress',response_body=NULL,expires_at=CURRENT_TIMESTAMP+INTERVAL '24 hours'", [fullScope, keyHash, requestHash]);
  } catch { return handler(); } // table absent pre-migration: degrade gracefully
  const response = await handler();
  if (response.status >= 200 && response.status < 300) {
    try {
      const body = await response.clone().json();
      await execute("UPDATE idempotency_keys SET status='completed',response_status=?,response_body=?::jsonb WHERE scope=? AND key_hash=?", [response.status, JSON.stringify(body), fullScope, keyHash]);
    } catch { /* non-JSON: leave in_progress to expire */ }
  } else {
    try { await execute("DELETE FROM idempotency_keys WHERE scope=? AND key_hash=?", [fullScope, keyHash]); } catch { /* ignore */ }
  }
  return response;
}
