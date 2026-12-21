/**
 * Security headers, CSP and CORS policy (slice D).
 *
 * App pages/APIs (cookie-authenticated): strict same-origin CSP, framing
 * denied, no cross-origin reads. `unsafe-inline` is required for Next.js
 * inline bootstrap scripts/styles and Recharts inline styles; scripts are
 * still same-origin only (no third-party JS). Google Fonts is the only
 * external origin (stylesheet + font files, matching app/globals.css).
 *
 * Platform API (`/api/v1/*` and the OpenAI-compatible `/v1/*` aliases):
 * bearer-token auth, no cookies, so CORS is deliberately permissive —
 * `Access-Control-Allow-Origin: *` WITHOUT credentials — letting browser and
 * mobile SDKs call it with an Authorization header. Keys must still be kept
 * server-side wherever possible; CORS openness does not make a leaked key
 * safe. Preflight: routes that export OPTIONS answer 204 with these
 * headers; integrator note — every /v1 route should export OPTIONS (or add
 * middleware) so preflights never 405.
 *
 * HSTS / upgrade-insecure-requests are production-only so local http
 * development keeps working.
 */
const isProduction = process.env.NODE_ENV === "production";

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  ...(isProduction
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
    : []),
];

const apiCorsHeaders = [
  { key: "Access-Control-Allow-Origin", value: "*" },
  { key: "Access-Control-Allow-Methods", value: "GET, POST, PATCH, PUT, DELETE, OPTIONS" },
  { key: "Access-Control-Allow-Headers", value: "Authorization, Content-Type, X-Api-Key, X-Request-Id" },
  { key: "Access-Control-Expose-Headers", value: "X-Request-Id, X-Conversation-Id, Retry-After" },
  { key: "Access-Control-Max-Age", value: "86400" },
  // Bearer API responses are meant to be read cross-origin; override the
  // same-origin CORP set for the app shell above.
  { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
  { key: "Vary", value: "Origin" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["mysql2", "pdf-parse", "mammoth", "exceljs"],
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/v1/:path*", headers: apiCorsHeaders },
      { source: "/v1/:path*", headers: apiCorsHeaders },
    ];
  },
};

export default nextConfig;
