import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function masterSecret(): Buffer {
  const secret = process.env.AI_APP_SECRET?.trim();
  if (!secret || secret.length < 64) throw new Error("AI_APP_SECRET must be configured as a random 64-character hexadecimal value.");
  if (!/^[a-f0-9]{64}$/i.test(secret)) throw new Error("AI_APP_SECRET must be 64 hexadecimal characters.");
  return Buffer.from(secret, "hex");
}

function derivedKey(purpose: string): Buffer {
  return createHmac("sha256", masterSecret()).update(`IAN-TECH-AI:${purpose}`).digest();
}

export function encryptSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derivedKey("provider-encryption"), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptSecret(blob: string): string {
  const [version, ivText, tagText, ciphertextText] = blob.split(".");
  if (version !== "v1" || !ivText || !tagText || !ciphertextText) throw new Error("Stored provider credential has an unsupported format.");
  const decipher = createDecipheriv("aes-256-gcm", derivedKey("provider-encryption"), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextText, "base64url")), decipher.final()]).toString("utf8");
}

export function hashPlatformKey(key: string): string {
  return createHmac("sha256", derivedKey("platform-api-keys")).update(key, "utf8").digest("hex");
}

export function apiKeyEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

export function newPlatformApiKey(): { secret: string; prefix: string } {
  const secret = `ITAI_${randomBytes(32).toString("base64url")}`;
  return { secret, prefix: secret.slice(0, 14) };
}

export function digestBytes(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}
