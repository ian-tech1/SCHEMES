# MovieBox → IAN TECH AI integration

This integration keeps the IAN TECH AI platform key on the MovieBox server. The browser calls MovieBox, and MovieBox calls IAN TECH AI using `Authorization: Bearer ...`.

## Server environment

Configure these variables only in the MovieBox server/Vercel project. Do not prefix them with `NEXT_PUBLIC_`, `VITE_`, or any other browser-exposed prefix.

```env
IANTECH_AI_BASE_URL=https://iantech-ai.vercel.app
IANTECH_AI_API_KEY=ITAI_<your-scoped-key>
```

The key should have only the permissions MovieBox needs. For chat, grant `chat:completions`; for document generation, grant `generate:documents`; for model discovery, grant `models:read`.

## Install the client

Copy `iantech-ai-client.ts` into the MovieBox server source. It uses only the built-in `fetch` API and requires Node 18 or newer.

## Express-style MovieBox route

```ts
import express from "express";
import { ianTechAI, IANTechAIError } from "./iantech-ai-client";

const app = express();
app.use(express.json({ limit: "64kb" }));

// Browser/mobile clients call this MovieBox route. They never receive the ITAI key.
app.post("/api/ai/chat", async (req, res) => {
  try {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt || prompt.length > 20_000) {
      return res.status(400).json({ error: "prompt must contain 1–20,000 characters" });
    }

    const result = await ianTechAI().chat({
      messages: [
        { role: "system", content: "You are the MovieBox assistant. Be concise and accurate." },
        { role: "user", content: prompt },
      ],
      // Omit model to use the configured IAN TECH AI default model.
      max_tokens: 1200,
      temperature: 0.4,
    });

    return res.json({
      answer: result.choices[0]?.message.content ?? "",
      requestId: res.getHeader("x-request-id") ?? undefined,
      usage: result.usage,
    });
  } catch (error) {
    if (error instanceof IANTechAIError) {
      // Do not forward the platform key or raw upstream response to clients.
      console.error("IAN TECH AI request failed", {
        status: error.status,
        code: error.code,
        requestId: error.requestId,
      });
      return res.status(error.status >= 400 && error.status < 500 ? error.status : 502).json({
        error: "AI service request failed",
        code: error.code ?? "upstream_error",
        requestId: error.requestId,
      });
    }

    console.error("MovieBox AI route failed", error);
    return res.status(500).json({ error: "AI service is temporarily unavailable" });
  }
});
```

For Next.js App Router, place the same handler in `app/api/ai/chat/route.ts` and return `NextResponse.json(...)` instead of `res.status(...).json(...)`.

## MovieBox frontend call

The frontend calls MovieBox only:

```ts
const response = await fetch("/api/ai/chat", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ prompt }),
});

const data = await response.json();
if (!response.ok) throw new Error(data.error || "AI request failed");
console.log(data.answer);
```

Never do this in frontend code:

```ts
// Do not put IANTECH_AI_API_KEY in browser code.
fetch("https://iantech-ai.vercel.app/api/v1/chat/completions", {
  headers: { Authorization: `Bearer ${import.meta.env.IANTECH_AI_API_KEY}` },
});
```

## Deployment checklist

1. Add `IANTECH_AI_BASE_URL` and `IANTECH_AI_API_KEY` to MovieBox Production environment variables.
2. Redeploy MovieBox.
3. Configure an upstream provider and model in IAN TECH AI under **Admin → Providers**. Without a provider, authentication succeeds but chat/generation returns a provider error.
4. Test MovieBox with `POST /api/ai/chat`.
5. Check IAN TECH AI **Usage** for the request record.
6. Rotate the key if it was ever exposed in browser code, logs, screenshots, or chat.

## Direct server-side smoke test

Run this only from the MovieBox server or a secure terminal, never from browser JavaScript:

```bash
curl -X POST "$IANTECH_AI_BASE_URL/api/v1/chat/completions" \
  -H "Authorization: Bearer $IANTECH_AI_API_KEY" \
  -H "content-type: application/json" \
  -d '{"messages":[{"role":"user","content":"Reply with OK"}],"max_tokens":20}'
```
