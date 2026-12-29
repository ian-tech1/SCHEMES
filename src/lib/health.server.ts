/**
 * Deployment self-check (server-only).
 */
import { authConfigured, nativeGoogleConfigured } from "./auth/server";
import { emailAndPasswordEnabled } from "./auth/email-password";
import { dbBackendState, dbPooled, dbSource, ensureDbReady, getSql } from "./db";
import { loadDarajaRuntime } from "./integration-vars.server";
import { recentErrorCount } from "./error-log.server";
import { diagnoseGoogleOAuth } from "./auth/google-oauth";
import { writerRouterStatus } from "./ai-writer-router.server";

export type HealthStatus = "ok" | "warn" | "fail";

export type HealthCheck = {
  id: string;
  label: string;
  status: HealthStatus;
  detail: string;
};

export type HealthReport = {
  ok: boolean;
  /** ok/not-ok only — never a key, host, user or connection string. */
  version: string;
  databaseOk: boolean;
  app: string;
  time: string;
  environment: string;
  checks: HealthCheck[];
  database: {
    backend: "neon" | "pglite" | "unconfigured";
    pooled: boolean;
    ready: boolean;
    appliedCount: number;
    pendingCount: number;
  };
  auth: {
    configured: boolean;
    emailPassword: boolean;
  };
  /** Feature toggles / admin overrides: presence by NAME only. */
  toggles: Record<string, boolean>;
  recentErrors15m: number;
};

const APP_NAME = "IANTECH SCHEMES";

function firstValidAuthUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  for (const piece of value.split(/[\s,]+/)) {
    const candidate = piece.trim().replace(/\/+$/, "");
    if (!candidate || candidate.includes("your-app") || candidate.startsWith("://")) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      continue;
    }
  }
  return undefined;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
}

function versionOf(version: string): [number, number] {
  const [major = 0, minor = 0] = version.replace(/^v/, "").split(".").map(Number);
  return [major, minor];
}

export async function healthReport(): Promise<HealthReport> {
  let bootstrapError: string | null = null;
  // On a production host without DATABASE_URL, do not cold-start embedded
  // PGlite inside a health check (slow/failing there caused the live 503).
  const degradedNoDb = dbSource === "pglite" && isProduction();
  if (degradedNoDb) bootstrapError = "DATABASE_URL not set";
  try {
    if (!degradedNoDb) await withTimeout(ensureDbReady(), 20_000);
  } catch (err) {
    bootstrapError = message(err);
  }
  const secretSource: "env" | "derived" | "ephemeral" = process.env.BETTER_AUTH_SECRET?.trim()
    ? "env"
    : "ephemeral";
  let applied: string[] = [];
  let dbError: string | null = bootstrapError;
  if (!dbError) {
    try {
      const sql = await getSql();
      const rows = await sql<{ name: string }>`select name from _migrations order by name`;
      applied = rows.map((row) => row.name);
    } catch (err) {
      dbError = message(err);
    }
  }
  const db = {
    backend: dbSource,
    ready: !dbError,
    migrations: applied,
    applied,
    pending: [] as string[],
    error: dbError,
  };
  const checks: HealthCheck[] = [];

  if (db.error || bootstrapError) {
    checks.push({
      id: "database",
      label: "Database connection",
      // PGlite fallback failing on a serverless host must not 503 the whole
      // site: public pages still serve; only accounts/saves need DATABASE_URL.
      status: dbSource === "pglite" && isProduction() ? "warn" : "fail",
      detail: dbSource === "pglite" && isProduction()
        ? "No DATABASE_URL is set on this deployment, so accounts and saves are paused. Public pages still work. Set DATABASE_URL (Neon pooled) in the hosting environment and redeploy."
        : "The database did not start. Check the deployment logs.",
    });
  } else if (dbSource === "pglite" && isProduction()) {
    checks.push({
      id: "database",
      label: "Database connection",
      status: "warn",
      detail:
"This deployment is using temporary in-memory storage. Accounts, schemes and payments would be lost on restart.",
    });
  } else {
    checks.push({
      id: "database",
      label: "Database connection",
      status: "ok",
      detail:
        dbSource === "neon"
          ? "Connected to the configured Postgres database."
          : "Using the embedded preview database.",
    });
  }

  if (db.pending.length) {
    checks.push({
      id: "migrations",
      label: "Schema migrations",
      status: db.error ? "warn" : "fail",
      detail: `${db.pending.length} migration(s) still to apply.`,
    });
  } else {
    checks.push({
      id: "migrations",
      label: "Schema migrations",
      status: "ok",
      detail: `${db.applied.length} of ${db.migrations.length} migrations applied.`,
    });
  }

  checks.push({
    id: "auth",
    label: "Sign-in",
    status: authConfigured ? "ok" : "warn",
    detail: authConfigured
      ? `Email and password sign-in is on${emailAndPasswordEnabled ? "" : " (only when a provider is configured)"}.`
: "Sign-in is switched off in this deployment.",
  });

  checks.push({
    id: "google-oauth",
    label: "Google sign-in",
    status: nativeGoogleConfigured ? "ok" : isProduction() ? "warn" : "ok",
    detail: nativeGoogleConfigured
      ? "Native Google sign-in is configured."
      : "Google sign-in is not configured yet; email sign-in remains available.",
  });

  checks.push({
    id: "auth-secret",
    label: "Session signing secret",
    status: secretSource === "env" ? "ok" : isProduction() ? "warn" : "ok",
    detail:
      secretSource === "env"
        ? "A session signing secret is configured."
        : "Sessions use a temporary secret in this environment and end when the process restarts.",
  });

  const adminSetupSecret = process.env.ADMIN_SETUP_SECRET?.trim() ?? "";
  checks.push({
    id: "admin-setup",
    label: "Initial admin setup",
    status: adminSetupSecret.length === 32 && Buffer.byteLength(adminSetupSecret, "utf8") === 32 ? "ok" : "warn",
    detail: adminSetupSecret.length === 32 && Buffer.byteLength(adminSetupSecret, "utf8") === 32
      ? "The one-time admin setup credential is configured."
      : "The one-time admin setup credential is not configured to the required length.",
  });

  const publicUrl = firstValidAuthUrl(process.env.BETTER_AUTH_URL);
  checks.push({
    id: "auth-url",
    label: "Public URL",
    status: publicUrl ? "ok" : isProduction() ? "warn" : "ok",
    detail: publicUrl
      ? "The public sign-in address is configured."
      : "No public sign-in address is configured; the browser address is used.",
  });

  const writer = writerRouterStatus();
  checks.push({
    id: "ai",
    label: "AI writer",
    status: writer.configuredProviders > 0 ? "ok" : "warn",
    detail: writer.configuredProviders > 0
      ? `${writer.configuredProviders} AI provider(s) configured on this host (${writer.readySlots} ready slot(s), ${writer.cooledSlots} cooling down); local generator fallback is on.`
      : "No host AI provider variable is set; admin-desk writer keys and the local generator can still be used.",
  });
  const googleDiag = diagnoseGoogleOAuth(process.env, publicUrl ?? "https://schemes.iantech1.eu.cc");
  if (!googleDiag.configured) {
    checks.push({
      id: "google-oauth-vars",
      label: "Google sign-in variables",
      status: isProduction() ? "warn" : "ok",
      detail: `Missing on this project/environment: ${googleDiag.missing.join(", ")}. ${googleDiag.ownerHint}`,
    });
  }

  let darajaKey = Boolean(process.env.DARAJA_CONSUMER_KEY?.trim() && process.env.DARAJA_CONSUMER_SECRET?.trim());
  let darajaShort = (process.env.DARAJA_SHORTCODE ?? "").trim();
  let darajaPass = Boolean((process.env.DARAJA_PASSKEY ?? "").trim());
  const callbackSetting = (process.env.DARAJA_CALLBACK_URL ?? "").trim();
  const authOrigin = (process.env.BETTER_AUTH_URL ?? "").trim().replace(/\/+$/, "");
  let callback = callbackSetting.startsWith("https://")
    ? callbackSetting
    : authOrigin.startsWith("https://") ? `${authOrigin}/api/mpesa/callback` : "";
  if (!dbError) {
    try {
      const saved = await loadDarajaRuntime(await getSql());
      darajaKey = Boolean(saved.consumerKey && saved.consumerSecret);
      darajaShort = saved.shortcode || darajaShort;
      darajaPass = Boolean(saved.passkey);
      if (saved.callbackUrl.startsWith("https://")) callback = saved.callbackUrl;
    } catch {
      // ignore
    }
  }
  const darajaPay = Boolean(darajaShort && darajaPass && callback);
  checks.push({
    id: "mpesa",
    label: "M-Pesa prompt",
    status: darajaKey && darajaPay ? "ok" : "warn",
    detail: darajaKey && darajaPay
      ? "The M-Pesa prompt is configured."
      : "The M-Pesa prompt is not fully configured yet.",
  });

  const [major] = versionOf(process.version);
  checks.push({
    id: "runtime",
    label: "Node runtime",
    status: major >= 22 ? "ok" : "warn",
    detail: major >= 22 ? "The server runtime meets the app requirement." : "The server runtime is older than this app expects.",
  });

  return {
    ok: checks.every((check) => check.status !== "fail"),
    version: (process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 7),
    databaseOk: db.ready && dbBackendState !== "unconfigured",
    app: APP_NAME,
    time: new Date().toISOString(),
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    checks,
    database: {
      backend: dbBackendState,
      pooled: dbPooled,
      ready: db.ready,
      appliedCount: db.applied.length,
      pendingCount: db.pending.length,
    },
    auth: {
      configured: authConfigured,
      emailPassword: emailAndPasswordEnabled,
    },
    toggles: {
      teacherDesk: process.env.FEATURE_TEACHER_DESK !== "0",
      phoneOtp: Boolean(process.env.SMS_PROVIDER_API_KEY?.trim()),
      adminOverride: Boolean(process.env.ADMIN_OVERRIDE_ENABLED?.trim()),
      migrationsOptIn: process.env.SCHEMES_ALLOW_MIGRATIONS === "1",
    },
    recentErrors15m: recentErrorCount(),
  };
}
