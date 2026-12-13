# IAN TECH AI

Standalone AI platform and API for future IAN TECH applications. This directory is independently deployable and does not change the Schemes root app.

## Local development

```sh
npm install
cp .env.example .env.local
npm run db:migrate
npm run dev
```

Set `DATABASE_URL`, `AI_APP_SECRET`, and `ADMIN_SETUP_SECRET` in the runtime environment. Use a separate MySQL database for this app. Never commit `.env.local` or upstream provider keys. In Webdev Preview, the managed database URL is injected by the platform; provider keys are entered from the authenticated Providers screen and encrypted before persistence.

Open `/` for the dashboard, `/playground` for API testing, and `/docs` for the REST contract. To claim the initial administrator, sign in with Manus OAuth and submit the one-time setup secret. After a successful claim, the app permanently disables further bootstrap attempts.

## API

All versioned routes are under `/api/v1`. Use `Authorization: Bearer ITAI_…` for protected endpoints. The full key is displayed only once at creation. `/api/v1/health` reports service readiness without returning secrets.

- `POST /api/v1/chat/completions`
- `POST /api/v1/generate` with a `type` from the supported document list
- `GET /api/v1/models`
- `GET /api/v1/usage`
- `GET /api/v1/health`

See `docs/api.md` for request and response examples.

## Providers and data

The first implemented upstream adapter is OpenAI-compatible Chat Completions. The provider identifier is returned with responses; unsupported providers are not impersonated. Add an upstream API key under Providers; it is encrypted with AES-256-GCM. `ITAI_…` platform keys are separate and stored as keyed hashes.

Knowledge uploads are private records in the app database, limited to 10 MiB per file. Indexing supports PDF, DOCX, TXT and XLSX; retrieval v1 uses lexical ranking and returns source references. Use a fresh independent database for production.

## Deployment

Create a separate hosting project with repository root `apps/iantech-ai`. Do not change the existing root Vercel project or its domain. Configure its own MySQL `DATABASE_URL`, `AI_APP_SECRET`, and `ADMIN_SETUP_SECRET`; do not reuse the Schemes database. Apply migrations once with `npm run db:migrate` before serving traffic. Add the trusted origin used for Manus OAuth redirect handling as `APP_PUBLIC_ORIGIN` if required by the host. Publishing and domain changes are separate owner actions.
