# Central IAN TECH AI integration

This repository keeps the existing IAN TECH Schemes application as the user-facing platform. The central service lives in `apps/iantech-ai` and is deployed separately. The integration sends the existing Schemes prompts through the central service while keeping the existing CBE normalizers, quality gates, document database, payment checks and PDF/DOCX/ZIP exporters unchanged.

## Deployment layout

Use two separate Vercel projects:

- **Schemes:** repository root `/`, the existing production site and its existing Postgres/Neon database.
- **IAN TECH AI:** Vercel project root `apps/iantech-ai`, with its own PostgreSQL database and its own application secrets.

Do not point the central service at the Schemes Postgres database. The central service migration must run against its dedicated PostgreSQL `DATABASE_URL`.

## Central service secrets

Configure these only on the `iantech-ai` Vercel project:

```text
AI_APP_SECRET=<at least 32 random bytes, stored as a protected secret>
ADMIN_SETUP_SECRET=<one-time administrator claim secret>
DATABASE_URL=<dedicated PostgreSQL DSN>
DATABASE_SSL=true
MANUS_PROJECT_ID=<OAuth project id>
MANUS_OAUTH_PORTAL_URL=<OAuth portal URL>
MANUS_OAUTH_API_URL=<OAuth API URL>
MANUS_JWT_SECRET=<platform JWT validation secret>
GOOGLE_CLIENT_ID=<server-only Google OAuth client ID>
GOOGLE_CLIENT_SECRET=<server-only Google OAuth client secret>
APP_PUBLIC_ORIGIN=https://<central-ai-domain>
```

Run `npm run db:migrate` once against the verified dedicated production database before serving traffic. Do not commit `.env.local`, provider keys or platform API keys.

Authentication supports Manus OAuth when its platform variables are available, Google OAuth through `/api/auth/google/callback`, and a standalone administrator account. Standalone setup is one-time, requires `ADMIN_SETUP_SECRET`, and stores only a salted scrypt password hash. For Google OAuth, register `https://iantech-ai.vercel.app/api/auth/google/callback` as an authorized redirect URI in the Google Cloud OAuth client.

After signing in to the central service, configure an OpenAI-compatible provider under **Providers**, create permanent profiles under **Instructions**, upload approved source material under **Knowledge base**, and create a least-privilege platform key under **API keys**.

For Schemes integration, the platform key should have:

- `chat:completions`
- `knowledge:search` when central knowledge collections are used
- no broader permissions unless another project explicitly needs them

## Schemes environment variables

Configure these only on the existing Schemes Vercel project:

```text
IANTECH_AI_MODE=central
IANTECH_AI_BASE_URL=https://<central-ai-domain>
IANTECH_AI_API_KEY=ITAI_<scoped-key>
IANTECH_AI_FALLBACK_LOCAL=true
IANTECH_AI_COLLECTION_IDS=<collection-uuid-1>,<collection-uuid-2>
```

The API key is read only by server code. Never put it in `VITE_*` variables, frontend code, browser storage, an APK or a committed file. Keep `IANTECH_AI_FALLBACK_LOCAL=true` during rollout. If the central request fails, returns malformed JSON or fails the existing quality gates, Schemes uses its previous provider pipeline instead of saving an incomplete document.

Leave `IANTECH_AI_MODE=local` until the central deployment, provider, database, API key and knowledge collections have been verified. The code also automatically stays local when the base URL or key is missing.

## Server-side request example

The Schemes application uses the existing structured prompt through the chat endpoint:

```bash
curl -X POST "$IANTECH_AI_BASE_URL/api/v1/chat/completions" \
  -H "Authorization: Bearer $IANTECH_AI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [
      {"role":"system","content":"Return one JSON object using the requested teaching-document schema."},
      {"role":"user","content":"Create a Grade 6 Mathematics lesson plan on fractions."}
    ],
    "response_format": {"type":"json_object"},
    "temperature": 0.4,
    "max_tokens": 5000,
    "collection_ids": ["00000000-0000-4000-8000-000000000000"],
    "task_type": "lesson-plan"
  }'
```

The `collection_ids` and `task_type` fields are optional. When supplied, the key must have `knowledge:search`; the service retrieves only ready documents from collections owned by the key's project owner and passes them to the provider as untrusted evidence.

## Verification checklist

1. Open the central service `/api/v1/health` endpoint and confirm database readiness.
2. Sign in to the central service and configure one provider and model.
3. Create a low-limit test platform key with the required scopes.
4. Test one chat completion and one document generation from the central Playground.
5. Upload a small approved TXT or PDF source and verify knowledge search with the test key.
6. Set the Schemes variables with fallback still enabled.
7. Generate one scheme, one lesson plan, one notes document and one revision paper from the existing Schemes UI.
8. Confirm the resulting documents retain their existing layouts and can be saved, unlocked and exported as PDF, DOCX and ZIP.
9. Test an invalid or revoked central key and confirm Schemes falls back or shows a safe error without exposing credentials.
10. Inspect central usage totals and provider/model identity after the test requests.
11. Only after these checks pass, consider setting `IANTECH_AI_FALLBACK_LOCAL=false` for a deliberate central-only rollout.

No deployment should be described as verified until these checks have been performed against the actual Vercel and Neon/MySQL environments.
