# IAN TECH AI

Standalone AI platform and API for future IAN TECH applications. This directory is independently deployable and does not change the Schemes root app.

## Local development

```sh
npm install
cp .env.example .env.local
npm run db:migrate
npm run dev
```

Set `DATABASE_URL`, `AI_APP_SECRET`, and `ADMIN_SETUP_SECRET` in the runtime environment. Use a separate PostgreSQL database for this app. Never commit `.env.local` or upstream provider keys. In Webdev Preview, the managed database URL is injected by the platform; provider keys are entered from the authenticated Providers screen and encrypted before persistence.

When running outside Webdev (including Vercel), also configure `MANUS_PROJECT_ID`, `MANUS_OAUTH_PORTAL_URL`, and `MANUS_OAUTH_API_URL` for the Manus application used for sign-in; these values are not automatically injected into Vercel. Set `APP_PUBLIC_ORIGIN` to the deployment's canonical HTTPS origin and ensure Manus OAuth accepts the callback URL `<APP_PUBLIC_ORIGIN>/api/auth/callback`. Do not copy database or session-signing secrets from another project.

Open `/` for the dashboard, `/playground` for API testing, and `/docs` for the REST contract. To claim the initial administrator, sign in with Manus OAuth and submit the one-time setup secret. After a successful claim, the app permanently disables further bootstrap attempts.

## API

All versioned routes are under `/api/v1`. Use `Authorization: Bearer ITAI_…` for protected endpoints. The full key is displayed only once at creation. `/api/v1/health` reports service readiness without returning secrets.

- `POST /api/v1/chat/completions`
- `POST /api/v1/embeddings` and `/v1/embeddings`
- `POST /api/v1/images/generations` and `/v1/images/generations`
- `POST /api/v1/generate` with a `type` from the supported document list
- `GET /api/v1/models`
- `GET /api/v1/usage` (totals plus limits/remaining)
- `GET /api/v1/documents`, `GET|DELETE /api/v1/documents/{id}`, `GET /api/v1/documents/{id}/export?format=docx|pdf|xlsx|md|txt|csv`
- `GET /api/v1/conversations`, `GET|DELETE /api/v1/conversations/{id}`
- `POST /api/v1/knowledge/search`
- `GET /api/v1/health`

See `docs/api.md` for request and response examples.

## Providers and data

The first implemented upstream adapter is OpenAI-compatible Chat Completions. The provider identifier is returned with responses; unsupported providers are not impersonated. Add an upstream API key under Providers; it is encrypted with AES-256-GCM. `ITAI_…` platform keys are separate and stored as keyed hashes.

Knowledge uploads are private records in the app database, limited to 10 MiB per file. Indexing supports PDF, DOCX, TXT and XLSX; retrieval v1 uses lexical ranking and returns source references. Use a fresh independent database for production.

## Deployment

Create a separate Vercel project with repository root `apps/iantech-ai`; do not change the existing Schemes projects or `schemes.iantech1.eu.cc`. Configure the new project's own PostgreSQL `DATABASE_URL`, `AI_APP_SECRET`, `ADMIN_SETUP_SECRET`, and Manus OAuth variables; do not reuse the Schemes database or the shared Webdev database. Set `APP_PUBLIC_ORIGIN` to the new deployment's canonical HTTPS origin and make sure its callback URL is accepted by Manus OAuth. Apply the migrations once with `npm run db:migrate` against the verified, dedicated production database before serving traffic. Publishing and custom-domain changes are separate owner actions.
