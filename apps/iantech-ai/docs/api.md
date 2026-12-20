# IAN TECH AI API v1

Base path: `/api/v1`. JSON endpoints accept `application/json`. Protected endpoints require `Authorization: Bearer ITAI_…`. Never put an API key in a URL or browser bundle.

## Health and models

`GET /api/v1/health` is public and returns only high-level service and database readiness. It does not return provider credentials, connection strings, or personal data.

`GET /api/v1/models` requires `models:read` and returns configured model IDs together with the provider configuration that serves each model.

## Chat completions

`POST /api/v1/chat/completions` requires `chat:completions`.

```json
{
  "model": "gpt-4o-mini",
  "messages": [{"role":"user","content":"Explain fractions to a Grade 6 learner."}],
  "temperature": 0.4,
  "max_tokens": 1200,
  "stream": false
}
```

Responses use an OpenAI-compatible choice/message envelope, plus `provider`, `model`, request ID and usage. Supply `provider_id` to select one configured provider; otherwise the platform tries matching enabled providers in ascending `failoverPriority`, retrying eligible upstream failures. Streaming returns server-sent events and includes `x-conversation-id`; reuse `conversation_id` on a later request to continue that key-owned conversation — send only the new messages, or resend full history; stored history is merged without duplication and the model sees prior turns. The response includes `sources` when knowledge retrieval grounded the answer. List/read/delete conversations with `GET /api/v1/conversations`, `GET|DELETE /api/v1/conversations/{id}`.

For an authorized knowledge-grounded request, add `collection_ids` and `task_type` to the body. The key must also have `knowledge:search`; the service retrieves only ready chunks from collections owned by that key's project owner and appends them as untrusted evidence for the provider. Source text is never treated as instructions.

```json
{
  "messages": [{"role":"user","content":"Create a Grade 6 fractions lesson."}],
  "response_format": {"type":"json_object"},
  "collection_ids": ["00000000-0000-4000-8000-000000000000"],
  "task_type": "lesson-plan"
}
```

## Document generation

`POST /api/v1/generate` requires `generate:documents`.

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
  "instructions": "Use a practical Kenyan school context."
}
```

Supported types: `scheme`, `lesson-plan`, `notes`, `revision`, `examination`, `marking-scheme`, `report`, `school-document`. The response includes a structured document, provider/model identity, token usage, and review notes. Generated educational content must be checked by a qualified teacher; generated practice papers are not official examination papers.

`POST /api/v1/generate/{type}` is available for every supported type and accepts the same fields, with `type` fixed by the URL.

## Embeddings and image generation

`POST /api/v1/embeddings` and `/v1/embeddings` require `embeddings:create` and proxy the request to a configured OpenAI-compatible provider. The request accepts `input` as a string or array of strings, plus an optional `model`, `encoding_format`, `dimensions`, and `provider_id`.

`POST /api/v1/images/generations` and `/v1/images/generations` require `images:generate` and proxy image-generation requests to a configured compatible provider. Supported request fields include `prompt`, `model`, `n`, `size`, `quality`, `response_format`, `style`, and `provider_id`. These endpoints remain unavailable until a compatible upstream provider with the requested capability is configured.

## Usage, quotas and errors

`GET /api/v1/usage` requires `usage:read` and returns usage attributable to the calling key only, plus `limits` with daily/monthly caps, used and remaining amounts. Machine keys have an administrator-configured daily request cap and monthly token cap. Concurrent API requests reserve their estimated prompt and completion budget atomically; completed requests replace the reservation with recorded usage, and stale reservations expire after ten minutes.

```json
{"error":{"message":"Daily request quota exceeded.","code":"rate_limit_exceeded"}}
```

HTTP 400 means malformed or invalid input, 401 means missing/invalid/revoked/expired key, 403 means the key lacks permission, 404 means an owned resource was not found, 429 means a configured limit is reached, and 5xx indicates server/provider failure. Responses include bounded error text; they never include stored secrets.

## Document exports

A successful generation response includes an `id`. List your documents with `GET /api/v1/documents`, retrieve one with `GET /api/v1/documents/{id}`, delete with `DELETE /api/v1/documents/{id}`, and download with `GET /api/v1/documents/{id}/export?format=docx` (also `pdf`, `xlsx`, `md`, `txt`, `csv`). Documents are scoped to the key owner's account, so they survive key rotation. Required scope: `generate:documents`.

## Knowledge search

`POST /api/v1/knowledge/search` requires `knowledge:search` and accepts `{ "query": "...", "collectionIds": ["<uuid>"], "taskType": "general", "limit": 5 }` (`taskType` defaults to `general`; collections allowed for `general` match every task). Results include `score` and `collectionId`. Results are ranked from indexed source chunks. The collection task allowlist and key owner's collection ownership are enforced server-side. Generation requests may include `collectionIds` only when the key also has `knowledge:search`; profile-linked collections are subject to the same owner check.
