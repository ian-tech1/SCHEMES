# IAN TECH AI

Standalone AI platform and API for IAN TECH applications (Schemes, MovieBox and future apps). This directory is independently deployable and does not change the Schemes root app.

## What it does

- **API v1** (`/api/v1`, OpenAI-compatible aliases under `/v1`): chat completions (streaming, conversations, knowledge grounding), Responses, CBC document generation (schemes, lesson plans, notes, revision/examination papers, marking schemes, reports, school documents), embeddings, image generation, documents with DOCX/PDF/XLSX/MD/TXT/CSV export, models, usage/quotas, health.
- **Knowledge base (RAG)**: upload PDF, DOCX, PPTX, XLSX, TXT, MD or CSV (≤10 MiB) into collections; paragraph-aware chunking; embeddings via the configured provider stored as JSONB vectors (no pgvector needed) with hybrid semantic + lexical retrieval and structured citations; lexical fallback when no embedding model is configured; SHA-256 dedupe, delete/reindex, private/shared/per-user sharing, storage stats, retrieval tester and document chat (`POST /api/v1/knowledge/chat`).
- **Users & admin**: Manus/Google OAuth plus local email+password accounts — self-service registration, email verification, password reset/change, DB-backed login throttling, admin user management (role, suspend/reactivate, verification, one-time reset links, session revocation) and an audit-log viewer. Non-admins are scoped to their own keys, documents and collections by server-side owner checks.
- **Keys, billing, analytics**: scoped, quota-controlled, rotatable `ITAI_` keys; plans/subscriptions/credits/invoices; usage/cost/error analytics. See `/catalogue` and `/docs` for the complete endpoint list.
- **Security**: provider keys AES-256-GCM-encrypted at rest, platform keys keyed-hashed, SSRF-pinned provider egress, CSRF-guarded session mutations, strict CSP/security headers, and a documented bearer-token CORS policy for `/api/v1` + `/v1` (`Allow-Origin: *`, no credentials).

## Local development

```sh
npm install
cp .env.example .env.local
npm run db:migrate
npm run dev
```

Checks: `npm run typecheck`, `npm run lint`, `npm test` (unit tests need no database; integration tests skip without `DATABASE_URL`).

## Environment (names only — never commit values)

Required: `DATABASE_URL` (dedicated PostgreSQL), `AI_APP_SECRET` (64 hex chars), `ADMIN_SETUP_SECRET`. Set `APP_PUBLIC_ORIGIN` to the canonical HTTPS origin (OAuth callbacks and emailed links). Outside Webdev (including Vercel) also configure `MANUS_PROJECT_ID`, `MANUS_OAUTH_PORTAL_URL`, `MANUS_OAUTH_API_URL` (and `MANUS_JWT_SECRET` for project-session validation), plus `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` for Google sign-in. `DATABASE_SSL=false` only for local PostgreSQL without TLS.

Optional:

| Name | Purpose |
|---|---|
| `EMBEDDING_MODEL` | Embedding model ID for knowledge RAG (must be in a configured provider's model list). Default: first configured model containing `embed`; none → lexical retrieval. |
| `ALLOW_REGISTRATION` | `false` closes self-service registration. |
| `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASS` (`SMTP_PASSWORD` alias), `SMTP_SECURE`, `MAIL_FROM` | Verification/password-reset email. Without SMTP the API reports `emailDelivery: "not_configured"` and admins issue one-time links from Users. |
| Billing provider names | See the billing slice docs (e.g. M-Pesa/Stripe) when enabling checkout. |

Never commit `.env.local` or upstream provider keys. Provider keys are entered from the authenticated Providers screen and encrypted before persistence. Do not copy database or session-signing secrets from another project.

## First run

Open `/` for the dashboard, `/playground` for API testing, `/docs` for the REST contract and `/catalogue` for the API hub. Claim the initial administrator at `/setup` (Manus sign-in + setup secret, or standalone local admin when OAuth is not configured); bootstrap then closes permanently. Regular users register from `/login`.

## API

All versioned routes are under `/api/v1`; use `Authorization: Bearer ITAI_…`. The full key is shown only once at creation. Highlights (complete list in `docs/api.md` / `GET /api/catalogue`):

- `POST /api/v1/chat/completions`, `POST /api/v1/responses`, `GET|DELETE /api/v1/conversations[/{id}]`
- `POST /api/v1/generate[/{type}]`, `GET /api/v1/education/curriculum`, `POST /api/v1/education/validate`
- `POST /api/v1/embeddings`, `POST /api/v1/images/generations` (plus `/v1` aliases)
- `POST /api/v1/knowledge/search`, `GET /api/v1/knowledge/collections`, `POST /api/v1/knowledge/chat`
- `GET|PATCH|DELETE /api/v1/documents[/{id}]`, `GET /api/v1/documents/{id}/export?format=docx|pdf|xlsx|md|txt|csv`
- `GET /api/v1/models[/{id}]`, `GET /api/v1/usage`, `GET /api/v1/health`
- Session: `/api/admin/keys`, `/api/billing/*`, `/api/admin/analytics`, `/api/admin/users`, `/api/admin/audit`, `/api/auth/local/*`

## Providers and data

Upstream adapters are OpenAI-compatible (native adapters where configured); the serving provider is returned with responses and unsupported providers are not impersonated. Knowledge uploads are private database records; extracted text and chunks never leave the platform except as grounding evidence to your configured provider. Use a fresh, independent database for production.

## Deployment

Create a separate Vercel project with repository root `apps/iantech-ai`; do not change the existing Schemes projects or `schemes.iantech1.eu.cc`. Configure the project's own `DATABASE_URL`, `AI_APP_SECRET`, `ADMIN_SETUP_SECRET`, OAuth and optional SMTP/embedding variables.

**Migrations are manual and must run before/with the deploy that needs them** — `npm run build` does not migrate. Apply with `npm run db:migrate` against the verified, dedicated production database (migration `0006_knowledge_users.sql` adds knowledge embeddings/sharing and user status/verification/reset/throttling tables; it is additive-only). Some code paths degrade gracefully pre-migration, but user/knowledge management needs the schema. Publishing and custom-domain changes are separate owner actions.
