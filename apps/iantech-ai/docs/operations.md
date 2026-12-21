# Operations notes (tranche 2)
- Migrations: production Vercel builds run additive migrations first and fail
  the build loudly on error (`scripts/build.mjs`); preview/local builds skip.
  `GET /api/v1/health` reports schema version + missing migrations (503 when behind).
- Idempotency: send `Idempotency-Key` on generation/billing POSTs; replays
  return the stored response for 24h, conflicting reuse returns 409.
- Webhooks: signed `x-itai-signature: sha256=<hmac>`; key material is
  sha256(secret) hex (only the hash is stored). 3 attempts + delivery log.
- Knowledge vectors: JSONB cosine today. pgvector path: enable extension,
  add `embedding vector(n)` column + ivfflat index, backfill from JSONB,
  switch search SQL — no API change. Do this when chunks exceed ~100k.
- Scanned PDFs: no OCR engine bundled (keeps deploy light). Uploads with no
  extractable text fail with a clear OCR-required message; OCR the file
  externally or upload a text PDF/DOCX. Revisit if teacher demand appears.
- Smoke: `npm run smoke -- https://iantech-ai.vercel.app`
