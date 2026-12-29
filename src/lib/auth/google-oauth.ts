/**
 * Google OAuth diagnosis for Schemes sites.
 *
 * Screenshot fault (schemes-amber.vercel.app): "Google sign-in failed.
 * Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel, and register
 * https://YOUR_DOMAIN/api/auth/callback/google ..."
 *
 * Causes, in order:
 * 1. Native Google is only registered server-side when BOTH variables
 *    exist in THAT Vercel project + environment. The ian-tech-schemes1
 *    project has them; a second project (schemes-amber) does not inherit
 *    them. Each of the 3 Schemes projects needs its own copy, in
 *    Production AND Preview, then a redeploy.
 * 2. The error text leaked owner setup instructions (with a literal
 *    YOUR_DOMAIN placeholder) to teachers. Teachers should see a plain
 *    message; the owner sees names/callback in the variables page.
 * 3. The displayed callback was derived from BETTER_AUTH_URL /
 *    VERCEL_PROJECT_PRODUCTION_URL, not the host actually being used,
 *    so on amber it can point at a different domain than the one Google
 *    must have registered. Every live host needs its own redirect URI:
 *    https://<host>/api/auth/callback/google
 */

export type GoogleOAuthDiagnosis = {
  configured: boolean;
  /** Variable NAMES only, never values. */
  missing: string[];
  /** Callback for the host actually in use. */
  callbackUrl: string;
  /** Safe message for teachers. */
  teacherMessage: string;
  /** Owner-only hint for the variables/admin page. */
  ownerHint: string;
};

export function googleCallbackUrl(origin: string): string {
  const clean = origin.trim().replace(/\/+$/, "");
  return `${clean}/api/auth/callback/google`;
}

export function diagnoseGoogleOAuth(
  env: Record<string, string | undefined>,
  requestOrigin: string,
): GoogleOAuthDiagnosis {
  const missing = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"].filter(
    (name) => !env[name]?.trim(),
  );
  const configured = missing.length === 0;
  const callbackUrl = googleCallbackUrl(requestOrigin);
  return {
    configured,
    missing,
    callbackUrl,
    teacherMessage: configured
      ? "Google sign-in did not finish. Please try again, or use your email and password."
      : "Google sign-in is not available on this site yet. Please use your email and password.",
    ownerHint: configured
      ? `Register ${callbackUrl} as an authorised redirect URI in Google Cloud Console for this host.`
      : `Add ${missing.join(" and ")} to this Vercel project (Production and Preview), register ${callbackUrl} in Google Cloud Console, then redeploy.`,
  };
}
