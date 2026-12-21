import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { execute, rows } from "@/lib/db";

/**
 * Session + authorization helpers.
 *
 * Roles: every account is `user` or `admin` (app_users.role). The database
 * row is authoritative — role/status are re-read on every request, never
 * trusted from JWT claims — so role changes and suspensions take effect
 * immediately. `requireUser` is the self-service gate for non-admins: routes
 * using it MUST scope every query to `user.userId` (own API keys, own
 * documents, own knowledge collections, plus collections shared with them).
 * `requireAdmin` additionally requires role='admin'.
 *
 * Sessions: 12h HS256 JWT cookie carrying the user's `session_version`
 * (claim `sv`, migration 0006). Password change/reset, suspension and admin
 * session revocation bump the version, invalidating older cookies. Tokens
 * issued before 0006 have no `sv` and are accepted only while the version
 * is still 1. Suspended users can be identified (so /api/auth/me can explain
 * the state) but `requireUser`/`requireAdmin` reject them with 403.
 */
export type AppUser = {
  userId: string;
  email: string;
  displayName: string;
  role: "user" | "admin";
  status: "active" | "suspended";
  emailVerified: boolean;
  sessionVersion: number;
};
type OAuthIdentity = { openId?: string; sub?: string; email?: string; name?: string; platforms?: string[] };

export function isAdmin(user: Pick<AppUser, "role"> | null | undefined): boolean {
  return user?.role === "admin";
}

export function clientIp(request: Request): string {
  return (request.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64)
    || request.headers.get("x-real-ip")?.trim().slice(0, 64)
    || "unknown";
}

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

let usersSchemaCache: { value: boolean; checkedAt: number } | null = null;
/** True when migration 0006 user columns exist. Cached 60s. */
export async function hasUsersV2(): Promise<boolean> {
  if (usersSchemaCache && Date.now() - usersSchemaCache.checkedAt < 60_000) return usersSchemaCache.value;
  try {
    const found = await rows<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name='app_users' AND column_name IN ('status','session_version','email_verified_at')",
    );
    usersSchemaCache = { value: found.length >= 3, checkedAt: Date.now() };
  } catch {
    usersSchemaCache = { value: false, checkedAt: Date.now() };
  }
  return usersSchemaCache.value;
}

type UserRow = {
  user_id: string; email: string; display_name: string; role: "user" | "admin";
  status?: string | null; email_verified_at?: string | Date | null; session_version?: number | null;
};

function toAppUser(row: UserRow): AppUser {
  return {
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    role: row.role === "admin" ? "admin" : "user",
    status: row.status === "suspended" ? "suspended" : "active",
    emailVerified: row.email_verified_at !== undefined ? Boolean(row.email_verified_at) : true,
    sessionVersion: Number(row.session_version || 1),
  };
}

async function syncUser(identity: OAuthIdentity, expectedSessionVersion?: number): Promise<AppUser | null> {
  const userId = String(identity.openId || identity.sub || "").trim();
  if (!userId) return null;
  const email = String(identity.email || "").trim().toLowerCase().slice(0, 254);
  const name = String(identity.name || "").trim().slice(0, 160);
  // Never blank out a stored email/name when an identity provider omits them.
  await execute(
    `INSERT INTO app_users (user_id,email,display_name) VALUES (?,?,?)
     ON CONFLICT (user_id) DO UPDATE SET
       email=CASE WHEN EXCLUDED.email<>'' THEN EXCLUDED.email ELSE app_users.email END,
       display_name=CASE WHEN EXCLUDED.display_name<>'' THEN EXCLUDED.display_name ELSE app_users.display_name END,
       updated_at=CURRENT_TIMESTAMP`,
    [userId, email, name || email || "IAN TECH user"],
  );
  const v2 = await hasUsersV2();
  const user = (await rows<UserRow>(
    v2
      ? "SELECT user_id,email,display_name,role,status,email_verified_at,session_version FROM app_users WHERE user_id=? LIMIT 1"
      : "SELECT user_id,email,display_name,role FROM app_users WHERE user_id=? LIMIT 1",
    [userId],
  ))[0];
  if (!user) return null;
  const appUser = toAppUser(user);
  if (expectedSessionVersion !== undefined && expectedSessionVersion !== appUser.sessionVersion) return null;
  if (expectedSessionVersion === undefined && appUser.sessionVersion > 1 && identity.platforms?.includes("app-session-legacy")) return null;
  return appUser;
}

export async function createAppSession(identity: OAuthIdentity) {
  const user = await syncUser(identity);
  if (!user) throw new Error("Sign-in did not return a user identity.");
  if (user.status === "suspended") throw new Error("This account has been suspended. Contact an administrator.");
  return new SignJWT({ email: user.email, name: user.displayName, role: user.role, sv: user.sessionVersion })
    .setProtectedHeader({ alg: "HS256" }).setSubject(user.userId).setIssuedAt().setExpirationTime("12h").sign(sessionSecret());
}

/** Invalidate every existing app session for a user (password/suspend/revoke). */
export async function revokeUserSessions(userId: string): Promise<void> {
  if (!(await hasUsersV2())) return;
  await execute("UPDATE app_users SET session_version=session_version+1,updated_at=CURRENT_TIMESTAMP WHERE user_id=?", [userId]);
}

export async function touchLastLogin(userId: string): Promise<void> {
  if (!(await hasUsersV2())) return;
  await execute("UPDATE app_users SET last_login_at=CURRENT_TIMESTAMP WHERE user_id=?", [userId]).catch(() => undefined);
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

async function verifyAppSession(token: string): Promise<{ identity: OAuthIdentity; sessionVersion?: number } | null> {
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    const sv = Number(payload.sv);
    return {
      identity: {
        openId: String(payload.sub || ""), email: String(payload.email || ""), name: String(payload.name || ""),
        ...(Number.isFinite(sv) && sv > 0 ? {} : { platforms: ["app-session-legacy"] }),
      },
      sessionVersion: Number.isFinite(sv) && sv > 0 ? sv : undefined,
    };
  } catch { return null; }
}

async function userFromToken(token: string | null | undefined): Promise<AppUser | null> {
  if (!token) return null;
  const appSession = await verifyAppSession(token);
  if (appSession) return syncUser(appSession.identity, appSession.sessionVersion);
  const identity = await verifyProjectSession(token);
  return identity ? syncUser(identity) : null;
}

export async function userFromRequest(request: Request): Promise<AppUser | null> {
  return userFromToken(cookieValue(request, "webdev_app_session"));
}

function authError(message: string, code: string, status: number) {
  return Response.json({ error: { message, code } }, { status, headers: { "cache-control": "no-store" } });
}

async function guardCsrf(request: Request): Promise<Response | null> {
  if (request.method === "GET" || request.method === "HEAD") return null;
  const { isCrossSiteRequest } = await import("@/lib/http");
  return isCrossSiteRequest(request) ? authError("Cross-site requests are not allowed.", "csrf_blocked", 403) : null;
}

/** Any active signed-in user (admin or self-service user). CSRF-guarded. */
export async function requireUser(request: Request): Promise<AppUser | Response> {
  const csrf = await guardCsrf(request);
  if (csrf) return csrf;
  const user = await userFromRequest(request);
  if (!user) return authError("Sign in is required.", "unauthorized", 401);
  if (user.status === "suspended") return authError("This account has been suspended. Contact an administrator.", "account_suspended", 403);
  return user;
}

export async function requireAdmin(request: Request): Promise<AppUser | Response> {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return authError("Administrator access is required.", "forbidden", 403);
  return user;
}

export function isResponse(value: unknown): value is Response { return value instanceof Response; }

export async function cookieSessionUser(): Promise<AppUser | null> {
  const cookieStore = await cookies();
  return userFromToken(cookieStore.get("webdev_app_session")?.value);
}
