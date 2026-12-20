import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function jsonError(message: string, status = 400, code = "invalid_request", headers?: HeadersInit) {
  return NextResponse.json({ error: { message: message.slice(0, 500), type: status >= 500 ? "server_error" : "invalid_request_error", code } }, { status, headers });
}

export async function parseJson<T>(request: Request, schema: { parse(value: unknown): T }, maxBytes = 128_000): Promise<T> {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > maxBytes) throw new Error("Request body is too large.");
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes) throw new Error("Request body is too large.");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("Request body must be valid JSON."); }
  try { return schema.parse(value); } catch (error) {
    if (error instanceof ZodError) throw new Error(error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; ").slice(0, 500));
    throw error;
  }
}

/** CSRF guard for cookie-authenticated mutations: reject cross-site requests. */
export function isCrossSiteRequest(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== new URL(request.url).host;
  } catch {
    return true;
  }
}

export function errorStatus(error: unknown): number {
  const status = Number((error as { status?: unknown })?.status);
  return status >= 400 && status <= 599 ? status : 500;
}
