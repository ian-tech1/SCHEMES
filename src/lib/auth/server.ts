/**
 * Self-hosted Better Auth for THIS app (server-only).
 *
 * Pre-wired for live preview + deploy — do not rewrite this file. To enable
 * local email/password, flip the flag in `./email-password` only (see auth skill).
 *
 * The app runs its own Better Auth at `/api/auth/*`, so the session cookie stays
 * on this app's own origin. Sign-in federates to the shared **Grok auth broker**
 * (`GROK_AUTH_ISSUER`) via the `genericOAuth` plugin — the broker brokers the
 * upstream sign-in methods (Google, X, …) and holds their shared secrets; this
 * app only holds its own client id/secret and names the upstream it wants via
 * each provider's `idp` hint.
 *
 * Tri-mode:
 *   - Deployed: the deployer injects a per-app `GROK_AUTH_*` + `BETTER_AUTH_URL`
 *     + `DATABASE_URL`, so real federated auth is persisted in Postgres.
 *   - Sandbox live preview: no injection -> falls back to the shared **preview
 *     client** (`./preview`) and derives the preview's `https://*.grok-sandbox.com`
 *     origin from the request, so real sign-in works (no demo users). Sessions
 *     and identities persist in the embedded PGLite DB (same DB as app data);
 *     the process restart wipes both. Live-preview iframe clients use a bearer
 *     token (partitioned cookies) — see `client.ts`.
 *   - Off (`VITE_AUTH_ENABLED=false`, the shipped default): no providers;
 *     `requireUserId` resolves a dev user with no database configured, and
 *     throws fail-closed once `DATABASE_URL` is set (see `verify.server.ts`).
 *
 * NEVER import this from client code — it pulls in `pg` + the preview secret +
 * server-only Better Auth internals. The client uses `@/lib/auth/client`;
 * components read the user via `@/lib/auth/use-current-user`; server functions get
 * a verified id via `@/lib/auth/middleware`.
 */
import { betterAuth } from "better-auth";
import { bearer, genericOAuth } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { getCookie } from "@tanstack/react-start/server";
import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { ensureDbReady, getPglite } from "../db";
import { emailAndPasswordEnabled } from "./email-password";
import { GATE_PROVIDER_ID, gateIdentitySessions } from "./gate-session.server";
import { GROK_PROVIDERS } from "./providers";
import { pgliteDialect } from "./pglite-dialect";
import {
  GROK_ISSUER_DEFAULT,
  PREVIEW_ALLOWED_HOSTS,
  PREVIEW_CLIENT_ID,
  PREVIEW_CLIENT_SECRET,
} from "./preview";

void ensureDbReady();

const globalAuthRef = globalThis as typeof globalThis & {
  __grokAuthPreviewSecret__?: string;
};
function previewAuthSecret(): string {
  globalAuthRef.__grokAuthPreviewSecret__ ??= randomBytes(32).toString("hex");
  return globalAuthRef.__grokAuthPreviewSecret__;
}

const env = (key: string): string | undefined => {
  const value = process.env[key]?.trim();
  return value ? value : undefined;
};

const authDisabled = env("VITE_AUTH_ENABLED") === "false";

const grokIssuer = env("GROK_AUTH_ISSUER") ?? GROK_ISSUER_DEFAULT;
// Preview client only works on *.grok-sandbox.com. On Vercel use native Google or a real GROK_AUTH client.
const grokClientIdFromEnv = env("GROK_AUTH_CLIENT_ID");
const grokClientSecretFromEnv = env("GROK_AUTH_CLIENT_SECRET");
const usingPreviewGrokClient = !grokClientIdFromEnv;
const grokClientId = grokClientIdFromEnv ?? PREVIEW_CLIENT_ID;
const grokClientSecret = grokClientSecretFromEnv ?? PREVIEW_CLIENT_SECRET;

/** Native Google OAuth (works on any Vercel domain). Set both in Vercel env. */
const googleClientId = env("GOOGLE_CLIENT_ID");
const googleClientSecret = env("GOOGLE_CLIENT_SECRET");
export const nativeGoogleConfigured = Boolean(googleClientId && googleClientSecret);

/** True when federated sign-in is active (real auth is enforced). */
export const authConfigured =
  !authDisabled && Boolean(grokClientId && grokClientSecret);

/** Broker OAuth only with a real per-app client (or forced preview OAuth). */
export const grokBrokerOAuthEnabled =
  authConfigured && (!usingPreviewGrokClient || Boolean(env("GROK_FORCE_PREVIEW_OAUTH")));

function firstValidOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  for (const piece of value.split(/[\s,]+/)) {
    const candidate = piece.trim().replace(/\/+$/, "");
    if (!candidate || /your[-_]?(app|domain)/i.test(candidate) || candidate.startsWith("://")) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      continue;
    }
  }
  return undefined;
}

const vercelHost = (env("VERCEL_PROJECT_PRODUCTION_URL") || env("VERCEL_URL") || "")
  .replace(/^https?:\/\//, "")
  .replace(/\/+$/, "");
const explicitBaseURL =
  firstValidOrigin(env("BETTER_AUTH_URL")) ??
  (vercelHost ? `https://${vercelHost}` : undefined);
const previewAllowedHosts: string[] = [...PREVIEW_ALLOWED_HOSTS];
const siteOrigins = ["https://schemes.iantech1.eu.cc", "https://schemes.iantech.eu.cc", "https://schemes-amber.vercel.app", "https://ian-tech-schemes1.vercel.app", "https://schemes-ian-s-projects.vercel.app", "https://schemes1.iantech.eu.cc", "https://ian-schemes1-ian-s-projects.vercel.app"]; const vercelAllowedHosts = ["*.vercel.app", ...siteOrigins.map((o) => new URL(o).host)];

const LOCAL_DEV_ORIGINS: string[] = [
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://[::1]:8080",
];
const baseURL = {
  allowedHosts: [
    ...previewAllowedHosts,
    ...vercelAllowedHosts,
    "localhost",
    "127.0.0.1",
    "[::1]",
    ...(explicitBaseURL ? [new URL(explicitBaseURL).host] : []),
  ],
  protocol: "auto" as const,
  fallback: explicitBaseURL ?? "http://localhost:8080",
};

const trustedOrigins: string[] = [
  ...previewAllowedHosts,
  ...previewAllowedHosts.flatMap((host) => [`https://${host}`, `http://${host}`]),
  "*.vercel.app",
  ...siteOrigins, "https://*.vercel.app",
  ...(explicitBaseURL ? [explicitBaseURL] : []),
  ...LOCAL_DEV_ORIGINS,
];

const databaseUrl = env("DATABASE_URL");

const issuerBase = grokIssuer.replace(/\/+$/, "");
const grokAuthorizationUrl = `${issuerBase}/api/auth/oauth2/authorize`;
const grokTokenUrl = `${issuerBase}/api/auth/oauth2/token`;
const grokUserInfoUrl = `${issuerBase}/api/auth/oauth2/userinfo`;

const database = databaseUrl
  ? new Pool({ connectionString: databaseUrl })
  : { dialect: pgliteDialect(() => getPglite()), type: "postgres" as const };

export const SESSION_TOKEN_COOKIE = "__Host-grok-auth.session_token";

const grokOAuthPlugin = grokBrokerOAuthEnabled
  ? genericOAuth({
      config: GROK_PROVIDERS.map(({ providerId, idp }) => ({
        providerId,
        clientId: grokClientId as string,
        clientSecret: grokClientSecret as string,
        authorizationUrl: grokAuthorizationUrl,
        tokenUrl: grokTokenUrl,
        userInfoUrl: grokUserInfoUrl,
        scopes: ["openid", "profile", "email"],
        authorizationUrlParams: { idp, prompt: "login" },
      })),
    })
  : null;

export const auth = betterAuth({
  baseURL,
  secret: env("BETTER_AUTH_SECRET") ?? previewAuthSecret(),
  database,
  trustedOrigins,
  account: {
    encryptOAuthTokens: true,
    accountLinking: {
      enabled: true,
      trustedProviders: [
        ...GROK_PROVIDERS.map((p) => p.providerId),
        "google",
        GATE_PROVIDER_ID,
      ],
      requireLocalEmailVerified: false,
    },
  },
  session: { cookieCache: { enabled: true, maxAge: 300 } },
  ...(emailAndPasswordEnabled ? { emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128 } } : {}),
  // Explicit, not just production-default: sign-in/sign-up keep Better Auth's
  // stricter built-in rules on top of this ceiling.
  rateLimit: { enabled: true, window: 60, max: 100 },
  // Direct Google OAuth for deployed Vercel apps.
  // Redirect URI: https://<your-domain>/api/auth/callback/google
  ...(nativeGoogleConfigured
    ? {
        socialProviders: {
          google: {
            clientId: googleClientId as string,
            clientSecret: googleClientSecret as string,
            prompt: "select_account",
          },
        },
      }
    : {}),
  advanced: {
    useSecureCookies: false,
    defaultCookieAttributes: { secure: true, sameSite: "lax", path: "/" },
    cookies: {
      session_token: { name: SESSION_TOKEN_COOKIE },
      session_data: { name: "__Host-grok-auth.session_data" },
      account_data: { name: "__Host-grok-auth.account_data" },
      dont_remember: { name: "__Host-grok-auth.dont_remember" },
    },
  },
  plugins: [
    gateIdentitySessions(),
    ...(grokOAuthPlugin ? [grokOAuthPlugin] : []),
    bearer(),
    tanstackStartCookies(),
  ],
});

export function readSessionToken(): string | null {
  return getCookie(SESSION_TOKEN_COOKIE) ?? null;
}

export { GROK_PROVIDERS } from "./providers";
