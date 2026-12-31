# Schemes AI wired tranche (2026-12-29) — one batched PR, one deployment per project

Based on `schemes-migration-fix-upload` snapshot + `schemes-ai-update-upload`.
No push, no secrets, no accounts/keys created. Rotation only among keys Ian
legitimately holds; local/template generator is the never-empty fallback.

## Exact repo paths in this upload (11 files incl. this doc)
- `src/lib/ai-provider-env.ts` (new) — 28 providers, individual Vercel variable names, comma lists, ring merge/dedupe, names/counts-only status.
- `src/lib/ai-failover.ts` (new) — failure classification, cooldown+backoff+Retry-After, preferred-first rotation, budget 6 attempts/90s, local-fallback decision.
- `src/lib/ai-writer-router.server.ts` (new) — `runWriterWithFailover` adapter + `writerRouterStatus` (counts only).
- `src/lib/auth/google-oauth.ts` (new) — diagnosis by variable name, real-host callback, teacher-safe message vs owner hint.
- `src/lib/health.server.ts` (full file, wired) — AI check now counts configured providers/ready/cooled slots; missing Google variables named with owner hint + callback. Names/counts only.
- `src/lib/teacher-desk.ts` (full file, wired) — new original kinds: Report comments, Professional document; records outline + next lesson; library (add/search, cap 50) and free-trial state pure functions.
- `src/components/teacher-desk.tsx` (full file, wired) — Save to library, My library panel with search, trial remaining/exhausted note; new kinds appear automatically.
- `src/lib/ai-failover.test.ts`, `src/lib/ai-writer-router.test.ts`, `src/lib/teacher-desk.test.ts` — tests (18/18 pass locally).

## Remaining hunks (files not in the snapshot — apply in same PR)
1. `src/lib/ai.server.ts`: build ring via `mergeKeyRings(hostEnvKeyRing(process.env), hostProviderKeyRing(), savedRing)`, call `runWriterWithFailover` with existing per-provider call as `attempt` and `createLocalDraft` as `localFallback`; label local output for teacher review. Decide Grok in/out of writer order explicitly.
2. `src/lib/auth/client.ts`: replace setup-leaking Google error (literal YOUR_DOMAIN) with `diagnoseGoogleOAuth(...).teacherMessage`; keep email/password prominent.
3. Variables/admin page: show `diagnoseGoogleOAuth` owner hint + callback for current host and `providerEnvStatus` counts.

## Owner variables — repeat in EACH Schemes project, Production AND Preview, then ONE redeploy each
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (+ register `https://<each-host>/api/auth/callback/google`), `BETTER_AUTH_URL` = that site's own origin, `DATABASE_URL` pooled, `DATABASE_URL_UNPOOLED`, `BETTER_AUTH_SECRET`, `ADMIN_SETUP_SECRET`, `AI_CREDENTIALS_ENCRYPTION_KEY`, and any of `MANUS_API_KEY` / `AI_PROVIDER_KEYS_JSON` / individual provider names (e.g. `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `MISTRAL_API_KEY`, `DEEPSEEK_API_KEY`).

## Deployment discipline (Ian, 2026-12-29)
Do not complete the Vercel daily deployment limit: many changes in ONE batched
push/PR and ONE deployment per project, not small-small pushes. Deploy site 1,
verify health + Google + one generation, then site 2, then site 3.
