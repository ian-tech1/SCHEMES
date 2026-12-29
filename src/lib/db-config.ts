// BRITECH core (original implementation): pooled DB, no silent fallback,
// preview migrations never touch production. Pure helpers, unit-tested.
// Env NAMES only here — never log or return a connection string/host/user.

export interface DbEnv {
  DATABASE_URL?: string;
  DATABASE_URL_UNPOOLED?: string;
  DIRECT_URL?: string;
  VERCEL_ENV?: string;
  NODE_ENV?: string;
  VERCEL?: string;
  SCHEMES_ALLOW_MIGRATIONS?: string;
}

const clean = (v?: string) => (v && v.trim() ? v.trim() : undefined);

export function isProductionEnv(env: DbEnv): boolean {
  return env.VERCEL_ENV === "production" || (env.NODE_ENV === "production" && Boolean(env.VERCEL));
}

/** Neon pooled endpoints carry "-pooler" in the host. Boolean only — the
 *  host itself is never exposed to clients or health output. */
export function isPooledUrl(url?: string): boolean {
  if (!clean(url)) return false;
  try {
    return new URL(url as string).hostname.includes("-pooler");
  } catch {
    return false;
  }
}

export type DbBackend = "neon" | "pglite" | "unconfigured";

export function dbBackend(env: DbEnv): DbBackend {
  if (clean(env.DATABASE_URL)) return "neon";
  // Production without DATABASE_URL fails closed: public pages serve,
  // accounts/saves report "paused" — never silently run on in-memory PGlite
  // whose data vanishes on restart (the old 503 / lost-data trap).
  return isProductionEnv(env) ? "unconfigured" : "pglite";
}

export function databaseNotConfiguredMessage(): string {
  return "Database not configured on this deployment (DATABASE_URL missing): accounts and saves are paused, public pages still work.";
}

/** Migrations prefer a direct (unpooled) connection; runtime prefers pooled. */
export function migrationUrl(env: DbEnv): string | undefined {
  return clean(env.DATABASE_URL_UNPOOLED) ?? clean(env.DIRECT_URL) ?? clean(env.DATABASE_URL);
}

/** Preview/development builds must never migrate the production database.
 *  Only an explicit opt-in (branch database) allows it. */
export function migrationsAllowed(env: DbEnv): { allowed: boolean; reason: string } {
  if (!migrationUrl(env)) return { allowed: false, reason: "no DATABASE_URL — embedded fallback migrates itself" };
  const vercelEnv = env.VERCEL_ENV;
  if ((vercelEnv === "preview" || vercelEnv === "development") && env.SCHEMES_ALLOW_MIGRATIONS !== "1") {
    return {
      allowed: false,
      reason: `VERCEL_ENV=${vercelEnv}: skipping migrations so a preview build cannot migrate production (set SCHEMES_ALLOW_MIGRATIONS=1 only with a branch DATABASE_URL)`,
    };
  }
  return { allowed: true, reason: "production or local run with DATABASE_URL" };
}

/** Cache policy by data type (BRITECH): private/money/live = no-store,
 *  public changing = short SWR, hashed assets = immutable, HTML = no-cache
 *  so a phone never requests a deleted hashed chunk after redeploy. */
export const CACHE = {
  privateNoStore: "private, no-store",
  publicSwr: "public, max-age=30, stale-while-revalidate=120",
  publicRare: "public, max-age=3600, stale-while-revalidate=86400",
  htmlNoCache: "no-cache",
  hashedAsset: "public, max-age=31536000, immutable",
} as const;
