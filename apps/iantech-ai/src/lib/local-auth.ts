import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { execute, rows, withTransaction } from "@/lib/db";
import { createAppSession, hasUsersV2, revokeUserSessions } from "@/lib/auth";

/**
 * Local (email + password) accounts: bootstrap admin, self-service
 * registration, email verification, password reset/change, DB-backed
 * throttling and SMTP delivery.
 *
 * Environment (names only; values live in the deployment environment):
 *   ALLOW_REGISTRATION  "false" closes self-service registration.
 *   SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASS
 *   (SMTP_PASSWORD accepted as alias), SMTP_SECURE ("true" = implicit TLS,
 *   otherwise STARTTLS is used when the server offers it), MAIL_FROM.
 *   APP_PUBLIC_ORIGIN   canonical origin used in emailed links.
 * When SMTP is not configured, verification/reset emails are honestly
 * reported as `not_configured` — tokens are still issued so an admin can
 * hand over a one-time link from the Users page, and accounts remain usable
 * (unverified) rather than dead-ended.
 */

function scrypt(password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number }) {
  return new Promise<Buffer>((resolve, reject) => scryptCallback(password, salt, keyLength, options, (error, derived) => error ? reject(error) : resolve(derived as Buffer)));
}
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const KEY_LENGTH = 64;

export type LocalIdentity = { openId: string; email: string; name: string };
export type AuthTokenPurpose = "verify_email" | "password_reset";
export type MailDelivery = "sent" | "not_configured" | "failed";

export function oauthConfigured() {
  return Boolean(process.env.MANUS_PROJECT_ID?.trim() && process.env.MANUS_OAUTH_PORTAL_URL?.trim() && process.env.MANUS_OAUTH_API_URL?.trim());
}

export function registrationEnabled() {
  return process.env.ALLOW_REGISTRATION?.trim().toLowerCase() !== "false";
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, 254);
}

export function isValidEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

export function validateLocalPassword(password: string) {
  if (password.length < 12 || password.length > 256) throw new Error("Password must be between 12 and 256 characters.");
}

function equalSecret(leftText: string, rightText: string) {
  const left = Buffer.from(leftText);
  const right = Buffer.from(rightText);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function hashPassword(password: string) {
  validateLocalPassword(password);
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, KEY_LENGTH, { N: SCRYPT_COST, r: SCRYPT_BLOCK_SIZE, p: SCRYPT_PARALLELIZATION }) as Buffer;
  return `scrypt$${SCRYPT_COST}$${SCRYPT_BLOCK_SIZE}$${SCRYPT_PARALLELIZATION}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

async function verifyPassword(password: string, encoded: string) {
  const [algorithm, n, r, p, saltText, hashText] = encoded.split("$");
  if (algorithm !== "scrypt" || !n || !r || !p || !saltText || !hashText) return false;
  try {
    const salt = Buffer.from(saltText, "base64url");
    const expected = Buffer.from(hashText, "base64url");
    const actual = await scrypt(password, salt, expected.length, { N: Number(n), r: Number(r), p: Number(p) }) as Buffer;
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------- throttling */

export type ThrottlePurpose = "login" | "register" | "password_reset" | "verify_email";
const THROTTLE_LIMITS: Record<ThrottlePurpose, { email: number; ip: number; windowMinutes: number }> = {
  login: { email: 10, ip: 30, windowMinutes: 15 },
  register: { email: 5, ip: 10, windowMinutes: 60 },
  password_reset: { email: 5, ip: 20, windowMinutes: 60 },
  verify_email: { email: 10, ip: 30, windowMinutes: 60 },
};

export function throttleDecision(purpose: ThrottlePurpose, emailFailures: number, ipFailures: number) {
  const limits = THROTTLE_LIMITS[purpose];
  const limited = emailFailures >= limits.email || ipFailures >= limits.ip;
  return { limited, retryAfterSeconds: limited ? limits.windowMinutes * 60 : 0, limits };
}

// Fallback when migration 0006 has not run yet: same limits, per-instance.
const memoryAttempts = new Map<string, number[]>();
function memoryCount(key: string, windowMs: number): number {
  const cutoff = Date.now() - windowMs;
  const kept = (memoryAttempts.get(key) || []).filter((at) => at > cutoff);
  memoryAttempts.set(key, kept);
  return kept.length;
}

export async function checkAuthThrottle(purpose: ThrottlePurpose, email: string, ip: string) {
  const limits = THROTTLE_LIMITS[purpose];
  const normalized = normalizeEmail(email);
  try {
    const [row] = await rows<{ email_failures: number; ip_failures: number }>(
      `SELECT
         COUNT(*) FILTER (WHERE email_lower=? AND success=0) AS email_failures,
         COUNT(*) FILTER (WHERE ip=? AND success=0) AS ip_failures
       FROM auth_attempts
       WHERE purpose=? AND created_at > CURRENT_TIMESTAMP - (? * INTERVAL '1 minute')`,
      [normalized, ip, purpose, limits.windowMinutes],
    );
    return throttleDecision(purpose, Number(row?.email_failures || 0), Number(row?.ip_failures || 0));
  } catch {
    const windowMs = limits.windowMinutes * 60_000;
    return throttleDecision(
      purpose,
      memoryCount(`${purpose}:email:${normalized}`, windowMs),
      memoryCount(`${purpose}:ip:${ip}`, windowMs),
    );
  }
}

export async function recordAuthAttempt(purpose: ThrottlePurpose, email: string, ip: string, success: boolean) {
  const normalized = normalizeEmail(email);
  try {
    await execute(
      "INSERT INTO auth_attempts (purpose,email_lower,ip,success) VALUES (?,?,?,?)",
      [purpose, normalized, ip.slice(0, 64), success ? 1 : 0],
    );
    // Opportunistic cleanup keeps the table small without a cron job.
    if (Math.random() < 0.02) {
      await execute("DELETE FROM auth_attempts WHERE created_at < CURRENT_TIMESTAMP - INTERVAL '7 days'").catch(() => undefined);
    }
  } catch {
    if (!success) {
      for (const key of [`${purpose}:email:${normalized}`, `${purpose}:ip:${ip}`]) {
        const list = memoryAttempts.get(key) || [];
        list.push(Date.now());
        memoryAttempts.set(key, list.slice(-100));
      }
    }
  }
}

/* ------------------------------------------------------------------- mail */

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim() && (process.env.MAIL_FROM?.trim() || process.env.SMTP_USER?.trim()));
}

function mailFromAddress(): string {
  const raw = process.env.MAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || "";
  const match = /<([^>]+)>/.exec(raw);
  return (match ? match[1] : raw).trim();
}

type SmtpSession = {
  socket: Socket;
  buffer: string;
  waiters: ((line: string) => void)[];
};

async function smtpRead(session: SmtpSession): Promise<string> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const lines = session.buffer.split("\r\n");
    // A reply ends with "NNN " (space), continuations use "NNN-".
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^\d{3} /.test(lines[i])) {
        const reply = lines.slice(0, i + 1).join("\n");
        session.buffer = lines.slice(i + 1).join("\r\n");
        return reply;
      }
    }
    if (Date.now() > deadline) throw new Error("SMTP timeout.");
    await new Promise<void>((resolve) => {
      session.waiters.push(() => resolve());
      setTimeout(resolve, 1000);
    });
  }
}

async function smtpCommand(session: SmtpSession, command: string, expected: number[]): Promise<string> {
  session.socket.write(`${command}\r\n`);
  const reply = await smtpRead(session);
  const code = Number(reply.slice(0, 3));
  if (!expected.includes(code)) throw new Error(`SMTP rejected a step with code ${code}.`);
  return reply;
}

/**
 * Minimal SMTP sender (EHLO, STARTTLS/implicit TLS, AUTH LOGIN, plain-text
 * message). Avoids adding a mail dependency for two transactional emails.
 */
export async function sendMail(input: { to: string; subject: string; text: string }): Promise<MailDelivery> {
  if (!smtpConfigured()) return "not_configured";
  const host = process.env.SMTP_HOST!.trim();
  const port = Number(process.env.SMTP_PORT?.trim() || 587);
  const user = process.env.SMTP_USER?.trim() || "";
  const pass = process.env.SMTP_PASS?.trim() || process.env.SMTP_PASSWORD?.trim() || "";
  const implicitTls = process.env.SMTP_SECURE?.trim().toLowerCase() === "true" || port === 465;
  const from = mailFromAddress();
  let socket: Socket | undefined;
  try {
    socket = implicitTls
      ? tlsConnect({ host, port, servername: host })
      : netConnect({ host, port });
    socket.setTimeout(15_000);
    const session: SmtpSession = { socket, buffer: "", waiters: [] };
    socket.on("data", (chunk) => {
      session.buffer += chunk.toString("utf8");
      const waiters = session.waiters.splice(0);
      waiters.forEach((waiter) => waiter(session.buffer));
    });
    await new Promise<void>((resolve, reject) => {
      socket!.once(implicitTls ? "secureConnect" : "connect", () => resolve());
      socket!.once("error", reject);
    });
    const greeting = await smtpRead(session);
    if (!greeting.startsWith("220")) throw new Error("SMTP greeting was not accepted.");
    let extensions = await smtpCommand(session, `EHLO ${new URL(process.env.APP_PUBLIC_ORIGIN || "https://localhost").hostname}`, [250]);
    if (!implicitTls && /STARTTLS/i.test(extensions)) {
      await smtpCommand(session, "STARTTLS", [220]);
      const plain = session.socket;
      plain.removeAllListeners("data");
      const secure = tlsConnect({ socket: plain, servername: host });
      session.socket = secure;
      session.buffer = "";
      secure.on("data", (chunk) => {
        session.buffer += chunk.toString("utf8");
        const waiters = session.waiters.splice(0);
        waiters.forEach((waiter) => waiter(session.buffer));
      });
      await new Promise<void>((resolve, reject) => {
        secure.once("secureConnect", () => resolve());
        secure.once("error", reject);
      });
      extensions = await smtpCommand(session, `EHLO ${new URL(process.env.APP_PUBLIC_ORIGIN || "https://localhost").hostname}`, [250]);
    }
    if (user && pass) {
      await smtpCommand(session, "AUTH LOGIN", [334]);
      await smtpCommand(session, Buffer.from(user).toString("base64"), [334]);
      await smtpCommand(session, Buffer.from(pass).toString("base64"), [235]);
    }
    await smtpCommand(session, `MAIL FROM:<${from}>`, [250]);
    await smtpCommand(session, `RCPT TO:<${input.to}>`, [250, 251]);
    await smtpCommand(session, "DATA", [354]);
    const body = input.text.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
    session.socket.write(
      `From: IAN TECH AI <${from}>\r\nTo: <${input.to}>\r\nSubject: ${input.subject.replace(/[\r\n]/g, " ")}\r\n` +
      `MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n.\r\n`,
    );
    const accepted = await smtpRead(session);
    if (!accepted.startsWith("250")) throw new Error("SMTP did not accept the message.");
    await smtpCommand(session, "QUIT", [221]).catch(() => undefined);
    return "sent";
  } catch {
    return "failed";
  } finally {
    socket?.destroy();
  }
}

export function publicOrigin(requestOrigin?: string): string {
  return (process.env.APP_PUBLIC_ORIGIN?.trim().replace(/\/$/, "") || requestOrigin || "").replace(/\/$/, "");
}

/* ----------------------------------------------------------------- tokens */

export function hashAuthToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function authTokenTtlMs(purpose: AuthTokenPurpose): number {
  return purpose === "password_reset" ? 60 * 60_000 : 24 * 60 * 60_000;
}

export function isAuthTokenUsable(
  row: { expires_at: string | Date; used_at: string | Date | null } | null | undefined,
  now = Date.now(),
): boolean {
  if (!row || row.used_at) return false;
  return new Date(row.expires_at).getTime() > now;
}

/** Issue a single-use token; earlier unused tokens for the purpose die. */
export async function issueAuthToken(userId: string, purpose: AuthTokenPurpose, ip = ""): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + authTokenTtlMs(purpose)).toISOString();
  await withTransaction(async (connection) => {
    await connection.execute(
      "UPDATE auth_tokens SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND purpose=? AND used_at IS NULL",
      [userId, purpose],
    );
    await connection.execute(
      "INSERT INTO auth_tokens (id,user_id,purpose,token_hash,expires_at,requested_ip) VALUES (?,?,?,?,?,?)",
      [randomUUID(), userId, purpose, hashAuthToken(token), expiresAt, ip.slice(0, 64)],
    );
  });
  return token;
}

/** Consume a token atomically; returns the user ID or null. */
export async function consumeAuthToken(token: string, purpose: AuthTokenPurpose): Promise<string | null> {
  if (!token || token.length > 200) return null;
  const [row] = await rows<{ user_id: string; expires_at: string; used_at: string | null }>(
    "SELECT user_id,expires_at,used_at FROM auth_tokens WHERE token_hash=? AND purpose=? LIMIT 1",
    [hashAuthToken(token), purpose],
  );
  if (!isAuthTokenUsable(row)) return null;
  const result = await execute(
    "UPDATE auth_tokens SET used_at=CURRENT_TIMESTAMP WHERE token_hash=? AND purpose=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP",
    [hashAuthToken(token), purpose],
  );
  return result.affectedRows ? row.user_id : null;
}

export async function sendVerificationEmail(
  user: { userId: string; email: string; displayName: string },
  origin: string,
  ip = "",
): Promise<{ delivery: MailDelivery; token: string }> {
  const token = await issueAuthToken(user.userId, "verify_email", ip);
  const link = `${origin}/login?verifyToken=${encodeURIComponent(token)}`;
  const delivery = await sendMail({
    to: user.email,
    subject: "Verify your IAN TECH AI email address",
    text: `Hello ${user.displayName},\n\nVerify your email address for IAN TECH AI (link valid for 24 hours):\n${link}\n\nIf you did not create this account, ignore this message.`,
  });
  return { delivery, token };
}

export async function sendPasswordResetEmail(
  user: { userId: string; email: string; displayName: string },
  origin: string,
  ip = "",
): Promise<{ delivery: MailDelivery; token: string }> {
  const token = await issueAuthToken(user.userId, "password_reset", ip);
  const link = `${origin}/login?resetToken=${encodeURIComponent(token)}`;
  const delivery = await sendMail({
    to: user.email,
    subject: "Reset your IAN TECH AI password",
    text: `Hello ${user.displayName},\n\nReset your IAN TECH AI password (link valid for 1 hour, single use):\n${link}\n\nIf you did not request this, ignore this message; your password is unchanged.`,
  });
  return { delivery, token };
}

/* ---------------------------------------------------------------- accounts */

export async function localAdminSetupAvailable() {
  const [row] = await rows<{ admins: string }>("SELECT COUNT(*)::text AS admins FROM app_users WHERE role='admin'");
  return Number(row?.admins || 0) === 0;
}

async function createLocalAccount(input: {
  email: string; displayName: string; password: string; role: "user" | "admin"; emailVerified?: boolean;
}): Promise<{ userId: string; email: string; displayName: string; role: "user" | "admin" }> {
  validateLocalPassword(input.password);
  const email = normalizeEmail(input.email);
  const displayName = input.displayName.trim();
  if (!isValidEmail(email)) throw new Error("Enter a valid email address.");
  if (displayName.length < 2 || displayName.length > 160) throw new Error("Enter a valid display name.");
  const [existing] = await rows<{ user_id: string }>("SELECT user_id FROM app_users WHERE lower(email)=? LIMIT 1", [email]);
  if (existing) throw Object.assign(new Error("An account with this email already exists."), { code: "email_exists" });
  const userId = `local:${randomUUID()}`;
  const passwordHash = await hashPassword(input.password);
  const v2 = await hasUsersV2();
  await withTransaction(async (connection) => {
    await connection.execute("INSERT INTO app_users (user_id,email,display_name,role) VALUES (?,?,?,?)", [userId, email, displayName, input.role]);
    await connection.execute("INSERT INTO local_credentials (user_id,password_hash) VALUES (?,?)", [userId, passwordHash]);
    if (v2 && input.emailVerified) {
      await connection.execute("UPDATE app_users SET email_verified_at=CURRENT_TIMESTAMP WHERE user_id=?", [userId]);
    }
  });
  return { userId, email, displayName, role: input.role };
}

/**
 * Self-service registration. Returns `created:false` (without touching the
 * existing account) when the email is taken, so the route can answer
 * generically and avoid account enumeration / password-attach takeover.
 */
export async function registerLocalUser(input: { email: string; displayName: string; password: string }) {
  if (!registrationEnabled()) throw Object.assign(new Error("Registration is closed on this instance."), { code: "registration_closed" });
  try {
    const account = await createLocalAccount({ ...input, role: "user" });
    return { ...account, created: true };
  } catch (error) {
    if ((error as { code?: string }).code === "email_exists") {
      return { userId: "", email: normalizeEmail(input.email), displayName: input.displayName.trim(), role: "user" as const, created: false };
    }
    throw error;
  }
}

/** Admin-created local account (Users page). */
export async function createLocalUserByAdmin(input: { email: string; displayName: string; password: string; role: "user" | "admin" }) {
  return createLocalAccount({ ...input, emailVerified: true });
}

export async function createLocalAdmin(input: { email: string; displayName: string; password: string; setupSecret: string }) {
  const configuredSecret = process.env.ADMIN_SETUP_SECRET?.trim();
  if (!configuredSecret) throw new Error("Administrator bootstrap is not configured.");
  if (!equalSecret(input.setupSecret, configuredSecret)) throw new Error("Setup secret is incorrect.");
  validateLocalPassword(input.password);
  const email = normalizeEmail(input.email);
  const displayName = input.displayName.trim();
  if (!isValidEmail(email)) throw new Error("Enter a valid email address.");
  if (displayName.length < 2 || displayName.length > 160) throw new Error("Enter a valid display name.");
  const userId = `local:${randomUUID()}`;
  const passwordHash = await hashPassword(input.password);
  const v2 = await hasUsersV2();
  await withTransaction(async (connection) => {
    await connection.execute("SELECT pg_advisory_xact_lock(727272)");
    const [adminRows] = await connection.execute("SELECT COUNT(*)::text AS admins FROM app_users WHERE role='admin'", []);
    const admins = Number((adminRows as Array<{ admins?: string }>)[0]?.admins || 0);
    if (admins > 0) throw new Error("An administrator already exists. Bootstrap cannot be repeated.");
    await connection.execute("INSERT INTO app_users (user_id,email,display_name,role) VALUES (?,?,?,'admin')", [userId, email, displayName]);
    await connection.execute("INSERT INTO local_credentials (user_id,password_hash) VALUES (?,?)", [userId, passwordHash]);
    if (v2) await connection.execute("UPDATE app_users SET email_verified_at=CURRENT_TIMESTAMP WHERE user_id=?", [userId]);
    await connection.execute("INSERT INTO app_settings (setting_key,setting_value) VALUES ('admin_bootstrap_claimed',?) ON CONFLICT (setting_key) DO NOTHING", [userId]);
  });
  return { openId: userId, email, name: displayName } satisfies LocalIdentity;
}

const DUMMY_HASH = `scrypt$${SCRYPT_COST}$${SCRYPT_BLOCK_SIZE}$${SCRYPT_PARALLELIZATION}$${Buffer.alloc(16).toString("base64url")}$${Buffer.alloc(KEY_LENGTH).toString("base64url")}`;
export async function authenticateLocalUser(emailInput: string, password: string) {
  const email = normalizeEmail(emailInput);
  const v2 = await hasUsersV2();
  const [user] = await rows<{ user_id: string; email: string; display_name: string; password_hash: string; status?: string }>(
    v2
      ? "SELECT u.user_id,u.email,u.display_name,u.status,c.password_hash FROM app_users u JOIN local_credentials c ON c.user_id=u.user_id WHERE lower(u.email)=? LIMIT 1"
      : "SELECT u.user_id,u.email,u.display_name,c.password_hash FROM app_users u JOIN local_credentials c ON c.user_id=u.user_id WHERE lower(u.email)=? LIMIT 1",
    [email],
  );
  // Always run scrypt so unknown emails take the same time as wrong passwords.
  const verified = await verifyPassword(password, user?.password_hash || DUMMY_HASH);
  if (!user || !verified) return null;
  if (user.status === "suspended") {
    throw Object.assign(new Error("This account has been suspended. Contact an administrator."), { code: "account_suspended" });
  }
  return { openId: user.user_id, email: user.email, name: user.display_name } satisfies LocalIdentity;
}

export async function localSession(email: string, password: string) {
  const identity = await authenticateLocalUser(email, password);
  return identity ? createAppSession(identity) : null;
}

export async function findLocalUserByEmail(emailInput: string) {
  const v2 = await hasUsersV2();
  const [user] = await rows<{ user_id: string; email: string; display_name: string; status?: string }>(
    `SELECT u.user_id,u.email,u.display_name${v2 ? ",u.status" : ""} FROM app_users u
      JOIN local_credentials c ON c.user_id=u.user_id WHERE lower(u.email)=? LIMIT 1`,
    [normalizeEmail(emailInput)],
  );
  return user ? { userId: user.user_id, email: user.email, displayName: user.display_name, status: user.status || "active" } : null;
}

/** Request a reset email. Callers must answer generically either way. */
export async function requestPasswordReset(email: string, origin: string, ip = ""): Promise<{ delivery: MailDelivery | "no_account" }> {
  const user = await findLocalUserByEmail(email);
  if (!user || user.status === "suspended") return { delivery: "no_account" };
  const { delivery } = await sendPasswordResetEmail(user, origin, ip);
  return { delivery };
}

export async function resetPasswordWithToken(token: string, newPassword: string): Promise<boolean> {
  validateLocalPassword(newPassword);
  const userId = await consumeAuthToken(token, "password_reset");
  if (!userId) return false;
  const passwordHash = await hashPassword(newPassword);
  const v2 = await hasUsersV2();
  await execute(
    v2
      ? "UPDATE local_credentials SET password_hash=?,password_changed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE user_id=?"
      : "UPDATE local_credentials SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?",
    [passwordHash, userId],
  );
  // A reset proves mailbox control: mark verified and kill old sessions.
  if (v2) await execute("UPDATE app_users SET email_verified_at=COALESCE(email_verified_at,CURRENT_TIMESTAMP) WHERE user_id=?", [userId]);
  await revokeUserSessions(userId);
  return true;
}

export async function verifyEmailWithToken(token: string): Promise<boolean> {
  const userId = await consumeAuthToken(token, "verify_email");
  if (!userId) return false;
  if (await hasUsersV2()) {
    await execute("UPDATE app_users SET email_verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE user_id=?", [userId]);
  }
  return true;
}

/** Signed-in password change; revokes other sessions (caller re-issues). */
export async function changeLocalPassword(userId: string, currentPassword: string, newPassword: string) {
  validateLocalPassword(newPassword);
  const [row] = await rows<{ password_hash: string }>("SELECT password_hash FROM local_credentials WHERE user_id=? LIMIT 1", [userId]);
  if (!row) throw Object.assign(new Error("This account does not use a local password."), { code: "no_local_password" });
  if (!(await verifyPassword(currentPassword, row.password_hash))) {
    throw Object.assign(new Error("Current password is incorrect."), { code: "wrong_password" });
  }
  const passwordHash = await hashPassword(newPassword);
  const v2 = await hasUsersV2();
  await execute(
    v2
      ? "UPDATE local_credentials SET password_hash=?,password_changed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE user_id=?"
      : "UPDATE local_credentials SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?",
    [passwordHash, userId],
  );
  await revokeUserSessions(userId);
}
