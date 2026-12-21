# Schemes → IAN TECH AI integration

Root Schemes app lives on branch `feat/manus-ai-ian-tech-pwa`; this platform on
`feature/iantech-ai`. Wiring the client into root production from this branch
would cross that divergence, so the client ships here as a copy-in snippet.
When Ian approves, paste it into the Schemes server code and set env names
`IANTECH_AI_BASE_URL=https://iantech-ai.vercel.app` and
`IANTECH_AI_API_KEY` (per-application key, scope `education:generate`).

```ts
// server-only — never expose the key to the browser
export async function generateWithIanTechAI(input: Record<string, unknown>, idempotencyKey: string) {
  const res = await fetch(`${process.env.IANTECH_AI_BASE_URL}/api/v1/education/generate`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.IANTECH_AI_API_KEY}`,
      "idempotency-key": idempotencyKey, // safe retries: same key+body replays
    },
    body: JSON.stringify(input), // { type:"scheme-of-work", grade, subject, term, ... }
  });
  if (!res.ok) throw new Error(`IAN TECH AI ${res.status}: ${(await res.json()).error?.message}`);
  return res.json(); // structured document + validation + export links
}
```

OpenAPI: `GET /api/openapi.json`. Webhooks: admin → Webhooks page.
