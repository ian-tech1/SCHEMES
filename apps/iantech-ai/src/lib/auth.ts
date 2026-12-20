import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { execute, rows } from "@/lib/db";

export type AppUser = { userId: string; email: string; displayName: string; role: "user" | "admin" };
type OAuthIdentity = { openId?: string; sub?: string; email?: string; name?: string; platforms?: string[] };

function sessionSecret() {
  const secret = process.env.AI_APP_SECRET?.trim();
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) throw new Error("AI_APP_SECRET is not configured.");
  return new TextEncoder().encode(secret);
}

function cookieValue(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) { try { return decodeURIComponent(rest.join("=")); } catch { return rest.join("="); } }
  }
  return null;
}

async function syncUser(identity: OAuthIdentity): Promise<AppUser | null> {
  const userId = String(identity.openId || identity.sub || "").trim();
  if (!userId) return null;
  const email = String(identity.email || "").trim().toLowerCase().slice(0, 254);
  const name = String(identity.name || email || "IAN TECH user").trim().slice(0, 160);
  await execute("INSERT INTO app_users (user_id,email,display_name) VALUES (?,?,?) ON CONFLICT (user_id) DO UPDATE SET email=EXCLUDED.email,display_name=EXCLUDED.display_name,updated_at=CURRENT_TIMESTAMP", [userId, email, name]);
  const user = (await rows<{ user_id: string; email: string; display_name: string; role: "user" | "admin" }>("SELECT user_id,email,display_name,role FROM app_users WHERE user_id=? LIMIT 1", [userId]))[0];
  return user ? { userId: user.user_id, email: user.email, displayName: user.display_name, role: user.role } : null;
}

export async function createAppSession(identity: OAuthIdentity) {
  const user = await syncUser(identity);
  if (!user) throw new Error("Sign-in did not return a user identity.");
  return new SignJWT({ email: user.email, name: user.displayName })
    .setProtectedHeader({ alg: "HS256" }).setSubject(user.userId).setIssuedAt().setExpirationTime("12h").sign(sessionSecret());
}

async function verifyProjectSession(token: string): Promise<OAuthIdentity | null> {
  const key = process.env.MANUS_JWT_SECRET?.trim();
  const projectId = process.env.MANUS_PROJECT_ID?.trim();
  if (!key || !projectId) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(key), { algorithms: ["HS256"] });
    if (payload.appId !== projectId || payload.exp && payload.exp <= Math.floor(Date.now() / 1000)) return null;
    const userId = String(payload.openId || payload.sub || "");
    if (!userId) return null;
    const infoUrl = process.env.MANUS_OAUTH_API_URL?.trim();
    if (!infoUrl) return { openId: userId, email: String(payload.email || ""), name: String(payload.name || "") };
    const response = await fetch(`${infoUrl.replace(/\/$/, "")}/webdev.v1.WebDevAuthPublicService/GetUserInfoWithJwt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jwtToken: token, projectId }), signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    return await response.json() as OAuthIdentity;
  } catch { return null; }
}

async function verifyAppSession(token: string): Promise<OAuthIdentity | null> {
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    return { openId: String(payload.sub || ""), email: String(payload.email || ""), name: String(payload.name || "") };
  } catch { return null; }
}

export async function userFromRequest(request: Request): Promise<AppUser | null> {
  const token = cookieValue(request, "webdev_app_session");
  if (!token) return null;
  const identity = (await verifyAppSession(token)) || (await verifyProjectSession(token));
  return identity ? syncUser(identity) : null;
}

export async function requireAdmin(request: Request): Promise<AppUser | Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const { isCrossSiteRequest } = await import("@/lib/http");
    if (isCrossSiteRequest(request)) return Response.json({ error: { message: "Cross-site requests are not allowed.", code: "csrf_blocked" } }, { status: 403 });
  }
  const user = await userFromRequest(request);
  if (!user) return Response.json({ error: { message: "Sign in is required.", code: "unauthorized" } }, { status: 401 });
  if (user.role !== "admin") return Response.json({ error: { message: "Administrator access is required.", code: "forbidden" } }, { status: 403 });
  return user;
}

export function isResponse(value: unknown): value is Response { return value instanceof Response; }

export async function cookieSessionUser(): Promise<AppUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get("webdev_app_session")?.value;
  if (!token) return null;
  const identity = (await verifyAppSession(token)) || (await verifyProjectSession(token));
  return identity ? syncUser(identity) : null;
}
