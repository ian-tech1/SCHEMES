# Schemes update 2026-12-27 (original, Fuma-inspired patterns only)
Teacher Desk /teacher-desk: schemes/lesson plans/notes/CAT/exams/records outlines,
class memory tick-taught + coverage/next topic (device-saved), pricing
Free 1 document / Solo KES250 / Pro KES600 / School KES300 per teacher,
Kenyan phone OTP sign-in UI (SMS provider must be enabled server-side; no fake codes),
head/BOM/SBA/parent role views.
DB 503 fix: production without DATABASE_URL no longer eager-boots PGlite or
503s health; degraded warn, public pages serve, accounts paused until
DATABASE_URL (Neon pooled) + BETTER_AUTH_SECRET + ADMIN_SETUP_SECRET set in
Vercel env (names only) and redeploy. Neon pool bounded max5 + timeouts.
No copied content. Diff vs current main before upload; routeTree regen needed for /teacher-desk.
