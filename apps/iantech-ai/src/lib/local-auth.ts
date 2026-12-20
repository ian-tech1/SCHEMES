import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { rows, withTransaction } from "@/lib/db";
import { createAppSession } from "@/lib/auth";

function scrypt(password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number }) {
  return new Promise<Buffer>((resolve, reject) => scryptCallback(password, salt, keyLength, options, (error, derived) => error ? reject(error) : resolve(derived as Buffer)));
}
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const KEY_LENGTH = 64;

export type LocalIdentity = { openId: string; email: string; name: string };

export function oauthConfigured() {
  return Boolean(process.env.MANUS_PROJECT_ID?.trim() && process.env.MANUS_OAUTH_PORTAL_URL?.trim() && process.env.MANUS_OAUTH_API_URL?.trim());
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

export async function localAdminSetupAvailable() {
  const [row] = await rows<{ admins: string }>("SELECT COUNT(*)::text AS admins FROM app_users WHERE role='admin'");
  return Number(row?.admins || 0) === 0;
}

export async function createLocalAdmin(input: { email: string; displayName: string; password: string; setupSecret: string }) {
  const configuredSecret = process.env.ADMIN_SETUP_SECRET?.trim();
  if (!configuredSecret) throw new Error("Administrator bootstrap is not configured.");
  if (!equalSecret(input.setupSecret, configuredSecret)) throw new Error("Setup secret is incorrect.");
  validateLocalPassword(input.password);
  const email = input.email.trim().toLowerCase();
  const displayName = input.displayName.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email address.");
  if (displayName.length < 2 || displayName.length > 160) throw new Error("Enter a valid display name.");
  const userId = `local:${randomUUID()}`;
  const passwordHash = await hashPassword(input.password);
  await withTransaction(async (connection) => {
    await connection.execute("SELECT pg_advisory_xact_lock(727272)");
    const [adminRows] = await connection.execute("SELECT COUNT(*)::text AS admins FROM app_users WHERE role='admin'", []);
    const admins = Number((adminRows as Array<{ admins?: string }>)[0]?.admins || 0);
    if (admins > 0) throw new Error("An administrator already exists. Bootstrap cannot be repeated.");
    await connection.execute("INSERT INTO app_users (user_id,email,display_name,role) VALUES (?,?,?,'admin')", [userId, email, displayName]);
    await connection.execute("INSERT INTO local_credentials (user_id,password_hash) VALUES (?,?)", [userId, passwordHash]);
    await connection.execute("INSERT INTO app_settings (setting_key,setting_value) VALUES ('admin_bootstrap_claimed',?) ON CONFLICT (setting_key) DO NOTHING", [userId]);
  });
  return { openId: userId, email, name: displayName } satisfies LocalIdentity;
}

const DUMMY_HASH = `scrypt$${SCRYPT_COST}$${SCRYPT_BLOCK_SIZE}$${SCRYPT_PARALLELIZATION}$${Buffer.alloc(16).toString("base64url")}$${Buffer.alloc(KEY_LENGTH).toString("base64url")}`;
export async function authenticateLocalUser(emailInput: string, password: string) {
  const email = emailInput.trim().toLowerCase();
  const [user] = await rows<{ user_id: string; email: string; display_name: string; password_hash: string }>("SELECT u.user_id,u.email,u.display_name,c.password_hash FROM app_users u JOIN local_credentials c ON c.user_id=u.user_id WHERE lower(u.email)=? LIMIT 1", [email]);
  // Always run scrypt so unknown emails take the same time as wrong passwords.
  const verified = await verifyPassword(password, user?.password_hash || DUMMY_HASH);
  if (!user || !verified) return null;
  return { openId: user.user_id, email: user.email, name: user.display_name } satisfies LocalIdentity;
}

export async function localSession(email: string, password: string) {
  const identity = await authenticateLocalUser(email, password);
  return identity ? createAppSession(identity) : null;
}
