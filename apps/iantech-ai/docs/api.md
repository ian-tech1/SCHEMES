# IAN TECH AI API v1

Base path: `/api/v1` (OpenAI-compatible aliases under `/v1`). JSON endpoints accept `application/json`. Protected endpoints require `Authorization: Bearer ITAI_…` (or `x-api-key`). Never put an API key in a URL, browser bundle or mobile app — call from your server.

The complete, machine-readable endpoint list (generation, CBC education, chat, Responses, multimodal, knowledge/RAG, documents, models, keys, billing, usage, analytics, account/users/audit, integration) is served at `GET /api/catalogue` and rendered at `/docs` and `/catalogue`. This file documents behaviour and contracts.

## CORS and security headers

`/api/v1/*` and `/v1/*` are bearer-token APIs (no cookies), so CORS is deliberately permissive: `Access-Control-Allow-Origin: *`, methods `GET, POST, PATCH, PUT, DELETE, OPTIONS`, request headers `Authorization, Content-Type, X-Api-Key, X-Request-Id`, exposed headers `X-Request-Id, X-Conversation-Id, Retry-After`, max-age 86400, **without credentials**. Browser/mobile SDKs can therefore call the API directly — but a leaked key is still a leaked key: keep keys server-side, scope them least-privilege, set quotas, rotate on suspicion.

App pages and session APIs send a strict same-origin Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, a restrictive `Permissions-Policy`, and (in production) HSTS. Session mutations are CSRF-guarded (cross-site requests rejected).

## Errors, quotas, usage

Errors use `{ "error": { "message": "...", "code": "...", "type": "..." } }`:

| HTTP | Meaning |
|---|---|
| 400 | Malformed/invalid input |
| 401 | Missing, invalid, revoked or expired key / not signed in |
| 403 | Key lacks the required scope, account suspended, or CSRF-blocked |
| 404 | Resource not found — including resources owned by someone else |
| 409 | Conflict, e.g. identical knowledge file already indexed (`duplicate_document`) |
| 415 | Unsupported knowledge file type |
| 429 | Daily request quota, monthly token quota, or auth throttling (`Retry-After` set) |
| 5xx | Provider/service failure; bounded message, never stored secrets |

Responses carry `x-request-id`. Keys have daily-request and monthly-token quotas; concurrent requests reserve estimated tokens atomically and reconcile to actual usage; stale reservations expire after ten minutes. `GET /api/v1/usage` (`usage:read`) returns calling-key totals, daily series and `limits` (caps, used, remaining).

## Health and models

`GET /api/v1/health` (alias `/v1/health`) is public and returns only high-level service/database readiness — no credentials or personal data.

`GET /api/v1/models` (`models:read`, alias `/v1/models`) returns configured model IDs with their provider configuration. `GET /api/v1/models/{id}` returns one model.

## Chat completions and Responses

`POST /api/v1/chat/completions` (`chat:completions`, alias `/v1/chat/completions`):

```json
{
  "model": "gpt-4o-mini",
  "messages": [{"role":"user","content":"Explain fractions to a Grade 6 learner."}],
  "temperature": 0.4,
  "max_tokens": 1200,
  "stream": false
}
```

OpenAI-compatible choice/message envelope plus `provider`, `model`, request ID and usage. `provider_id` pins one configured provider; otherwise enabled providers are tried in ascending failover priority with eligible failures retried. Streaming is SSE with `x-conversation-id`; reuse `conversation_id` to continue a key-owned conversation (send only new messages or resend full history — stored history is merged without duplication). List/read/delete conversations with `GET /api/v1/conversations`, `GET|DELETE /api/v1/conversations/{id}`.

`POST /api/v1/responses` (alias `/v1/responses`, `chat:completions`) accepts the OpenAI Responses-style `input` shape for stateful/tool-ready interactions.

### Knowledge-grounded chat

Add `collection_ids` and `task_type` to a chat request (key also needs `knowledge:search`). The service retrieves cited chunks from collections the key owner may read (own + shared-with-everyone + shared-with-owner), appends them as **untrusted evidence** (source text is never treated as instructions), and returns `sources` when grounding was used:

```json
{
  "messages": [{"role":"user","content":"Create a Grade 6 fractions lesson."}],
  "response_format": {"type":"json_object"},
  "collection_ids": ["00000000-0000-4000-8000-000000000000"],
  "task_type": "lesson-plan"
}
```

## Document generation and CBC education

`POST /api/v1/generate` and `POST /api/v1/generate/{type}` (`generate:documents`):

```json
{
  "type": "scheme",
  "grade": "Grade 7",
  "subject": "Mathematics",
  "strand": "Numbers",
  "term": "Term 1",
  "weeks": 10,
  "lessonsPerWeek": 4,
  "language": "English",
  "collectionIds": ["00000000-0000-4000-8000-000000000000"],
  "instructions": "Use a practical Kenyan school context."
}
```

Types: `scheme`, `lesson-plan`, `notes`, `revision`, `examination`, `marking-scheme`, `report`, `school-document`. The response includes the structured document, provider/model identity, token usage, sources (only references actually retrieved — citations are filtered server-side) and review notes. `collectionIds` requires `knowledge:search`; profile-linked collections pass the same owner check. Generated content is a draft: a qualified teacher must verify curriculum alignment, marks and answer keys; practice papers are not official examinations.

`GET /api/v1/education/curriculum` returns CBC reference data (grades/subjects/strands); `POST /api/v1/education/validate` structurally validates a generated document (lesson counts, marks totals, blueprint).

## Documents and exports

Generation returns an `id`. `GET /api/v1/documents`, `GET|PATCH|DELETE /api/v1/documents/{id}`, and `GET /api/v1/documents/{id}/export?format=docx|pdf|xlsx|md|txt|csv` (`generate:documents`). Documents are scoped to the key owner's account, so they survive key rotation.

## Embeddings and images

`POST /api/v1/embeddings` (`embeddings:create`) and `POST /api/v1/images/generations` (`images:generate`), plus `/v1` aliases, proxy to a configured compatible provider. Embeddings accept `input` (string or string array), `model`, `encoding_format`, `dimensions`, `provider_id`. Images accept `prompt`, `model`, `n`, `size`, `quality`, `response_format`, `style`, `provider_id`. Both are unavailable until a provider with that capability is configured.

## Knowledge base (RAG)

### Ingestion and management (signed-in session)

Collections and documents are managed in the Knowledge page or via session APIs (any signed-in user manages their **own**; admins manage all):

- `GET|POST /api/admin/knowledge/collections` — list readable collections / create (`name`, `description`, `allowedTasks`, `visibility: private|shared`, `sharedWith: [emailOrUserId]`).
- `GET|PATCH|DELETE /api/admin/knowledge/collections/{id}` — detail, rename/retask/rescope/reshare, delete (documents cascade).
- `GET|POST /api/admin/knowledge/documents` — list (filters `collectionId`, `status`, `q`) / upload multipart (`collectionId`, `file`, optional `force=true`).
- `GET|DELETE /api/admin/knowledge/documents/{id}` — detail with chunk previews / delete.
- `POST /api/admin/knowledge/documents/{id}/reindex` — re-extract, re-chunk, re-embed from stored bytes.
- `GET /api/admin/knowledge/stats` — storage statistics (admins: whole library; users: own).
- `POST /api/admin/knowledge/search` — retrieval preview with citations and the exact grounding context.

Uploads accept **PDF, DOCX, PPTX, XLSX, TXT, MD, CSV** up to 10 MiB. Text is extracted (PPTX slide + speaker-note text; CSV rows labelled by header; Markdown syntax stripped), chunked paragraph-aware (~1200 chars, ~120 overlap), and embedded when an embedding model is available — `EMBEDDING_MODEL` env, else the first configured provider model whose ID contains `embed`. Vectors are stored as JSONB and compared by cosine similarity in-app (no pgvector dependency). Without an embedding model, indexing still succeeds and retrieval is lexical; the upload response reports `retrieval: "hybrid" | "lexical"` honestly. Scanned-image PDFs have no text layer and are rejected (no OCR yet).

**Dedupe:** SHA-256 of the file bytes is checked within the target collection. A repeat upload returns `409 duplicate_document` with the existing document ID unless `force=true`.

**Sharing:** collections are private by default. `visibility: "shared"` publishes read-only access to every signed-in user / API-key owner (the admin-published library pattern); `sharedWith` grants read access to named users. Only the owner or an admin can upload into, modify or delete a collection — shared access is read-only. A collection whose `allowedTasks` includes `general` matches **every** task type; task-specific collections match only their tasks; a `general` search may use any readable collection.

### Retrieval API (API key)

- `GET /api/v1/knowledge/collections` (`knowledge:search`) — collections the key owner may search, for discovering IDs.
- `POST /api/v1/knowledge/search` (`knowledge:search`, alias `/v1/knowledge/search`):

```json
{ "query": "fractions assessment rubric", "collectionIds": ["<uuid>"], "taskType": "general", "limit": 5 }
```

Ranking is hybrid when stored embeddings and a query embedding exist (`0.55·cosine + 0.45·normalized lexical`), otherwise lexical; results are diversified to at most 3 chunks per document. Each result carries `text`, `score`, `lexicalScore`, `semanticScore`, `retrieval`, `reference` (e.g. `policy.pdf (chunk 4)`) and a structured `citation`; the response also includes a top-level `citations` array and overall `retrieval` mode.

- `POST /api/v1/knowledge/chat` (`knowledge:search` **and** `chat:completions`) — document-grounded answer:

```json
{ "query": "What does the policy say about moderation?", "collectionIds": ["<uuid>"], "taskType": "general", "limit": 6 }
```

Returns `answer`, OpenAI-style `choices`, structured `citations`, `sources`, `grounded` (false when nothing relevant was retrieved — the model is then told to say so rather than invent citations), provider/model and usage. Non-streaming; use chat completions with `collection_ids` for SSE.

## API keys (session)

`GET|POST /api/admin/keys`, `PATCH|DELETE /api/admin/keys/{id}`, `POST /api/admin/keys/{id}/rotate`, `GET /api/admin/keys/{id}/usage`. Non-admins manage only their own keys; admins see all. Secrets are shown once and stored as keyed hashes. Scopes: `chat:completions`, `generate:documents`, `models:read`, `usage:read`, `knowledge:search`, `embeddings:create`, `images:generate`.

## Billing (session)

`GET /api/billing/plans`, `GET /api/billing/subscription`, `POST /api/billing/checkout`, `GET /api/billing/invoices`, `POST /api/billing/cancel`. Plan limits and credits complement per-key quotas; checkout rails (M-Pesa/card) are configured by environment. See the Billing page.

## Analytics (session, admin)

`GET /api/admin/analytics` (breakdowns by key/provider/endpoint/user, error/latency), `GET /api/admin/analytics/export?format=csv`, `GET /api/admin/overview` (dashboard totals and provider health).

## Accounts, users and audit

Local accounts (email + password, scrypt-hashed) sit alongside Manus/Google OAuth:

- `POST /api/auth/local/register` — self-service registration (role `user`); disable with `ALLOW_REGISTRATION=false`. Answers generically if the email already has an account. Sends a verification email when SMTP is configured; otherwise reports `emailDelivery: "not_configured"` and the account works unverified.
- `POST /api/auth/local/login` — DB-backed throttling (10 failures/15 min per email, 30/15 min per IP, shared across instances). Suspended accounts are rejected.
- `POST /api/auth/local/verify-email` `{token}` — single-use, 24h. `POST /api/auth/local/resend-verification` (session).
- `POST /api/auth/local/forgot-password` — generic response, no account enumeration; honest `not_configured` when SMTP is absent. `POST /api/auth/local/reset-password` `{token, password}` — single-use, 1h, revokes all sessions.
- `POST /api/auth/local/change-password` (session) — revokes other sessions, re-issues yours.
- `GET /api/auth/me` — session user with `role`, `status`, `emailVerified`, `capabilities`. Role/status are re-read from the database on every request, so changes apply immediately. Non-admins are scoped to their own keys/documents/collections by server-side owner checks.
- `GET|POST /api/admin/users`, `PATCH /api/admin/users/{id}` (role, suspend/reactivate, mark verified; self-demotion/suspension and last-admin removal are blocked; suspension revokes sessions), `POST /api/admin/users/{id}` with `action: issue-password-reset | issue-email-verification | revoke-sessions` (one-time link returned once to the admin — the manual path when email is unavailable; never written to the audit log).
- `GET /api/admin/audit?q=&action=&actorId=&targetType=&sinceDays=&limit=&offset=` — audit-log viewer with 30-day action counts.

Email environment names: `SMTP_HOST`, `SMTP_PORT` (default 587; STARTTLS when offered, implicit TLS on 465 or `SMTP_SECURE=true`), `SMTP_USER`, `SMTP_PASS` (`SMTP_PASSWORD` alias), `MAIL_FROM`, `APP_PUBLIC_ORIGIN` (link origin).

## Examples

### cURL

```sh
curl -X POST "$IANTECH_AI_BASE_URL/api/v1/generate" \
  -H "Authorization: Bearer $IANTECH_AI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"type":"lesson-plan","subject":"Science","grade":"Grade 6","term":"Term 1"}'
```

### JavaScript (server)

```js
const response = await fetch(process.env.IANTECH_AI_BASE_URL + "/api/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": "Bearer " + process.env.IANTECH_AI_API_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    messages: [{ role: "user", content: "Explain fractions to a Grade 6 learner." }],
    collection_ids: [process.env.IANTECH_AI_COLLECTION_ID],
    task_type: "lesson-plan",
  }),
});
if (!response.ok) throw new Error("IAN TECH AI " + response.status);
const data = await response.json();
console.log(data.choices[0].message.content, data.sources ?? []);
```

### Python

```python
import os, requests

response = requests.post(
    os.environ["IANTECH_AI_BASE_URL"] + "/api/v1/knowledge/chat",
    headers={"Authorization": "Bearer " + os.environ["IANTECH_AI_API_KEY"]},
    json={"query": "What does the assessment policy say about moderation?",
          "collectionIds": [os.environ["IANTECH_AI_COLLECTION_ID"]]},
    timeout=120,
)
response.raise_for_status()
data = response.json()
print(data["answer"])
for citation in data["citations"]:
    print(f"[{citation['index']}] {citation['reference']}")
```

### Android (Java)

Never embed an `ITAI_` key in an APK — it can be extracted. Call your own backend (authenticated with your app session), which holds the key and forwards to IAN TECH AI:

```java
RequestBody body = RequestBody.create(
    "{\"messages\":[{\"role\":\"user\",\"content\":\"Explain fractions\"}]}",
    MediaType.get("application/json"));
Request request = new Request.Builder()
    .url(BuildConfig.AI_PROXY_URL + "/api/v1/chat/completions")
    .header("Authorization", "Bearer " + sessionToken)
    .post(body)
    .build();
try (Response response = client.newCall(request).execute()) {
    if (!response.isSuccessful()) throw new IOException("HTTP " + response.code());
    JSONObject json = new JSONObject(response.body().string());
    String answer = json.getJSONArray("choices")
        .getJSONObject(0).getJSONObject("message").getString("content");
}
```

## Schemes integration guide

1. Create a least-privilege key for Schemes (e.g. `generate:documents` + `knowledge:search` + `usage:read`), named per environment for usage attribution, with sensible quotas.
2. Optionally upload curriculum/reference files to a knowledge collection, share it appropriately, and copy the collection ID.
3. In the Schemes app's **server** environment set `IANTECH_AI_BASE_URL` (e.g. `https://iantech-ai.vercel.app`), `IANTECH_AI_API_KEY`, and optionally `IANTECH_AI_COLLECTION_ID`. Never expose these to the browser bundle.
4. From a Schemes server route, `POST /api/v1/generate` with the CBC fields; render `document.sections`, display `sources`, and keep the returned document `id` for DOCX/PDF/XLSX export.
5. Handle 429 with backoff, 401/403 as a key/scope alert, provider 5xx with a teacher-friendly retry. Log `x-request-id`, never the key.
6. Monitor `GET /api/v1/usage` and Analytics; rotate the key from API keys if it is ever exposed.
