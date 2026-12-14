# IAN TECH Schemes

Kenyan CBC desk for Junior School: schemes of work, textbook-style notes, lesson plans and exam papers. Teachers pick a strand and every sub-strand comes with it. Notes follow strand, sub-strand, meaning, importance, steps, worked examples and an exercise. Grade 9 Mathematics exams can use the 2026 paper layout (Section A and five Section B tasks).

## Local AI (no API keys)

The **Local AI** page (`/local-generate`) runs models entirely in the browser. No API key is required and nothing leaves the device after the model is cached.

**Engines:**
- **Chrome built-in** — Gemini Nano (zero download if already present in Chrome 148+)
- **WebLLM** — powerful WebGPU models (Llama 3.2, Qwen2.5, Phi-3.5, Gemma 2)
- **Transformers.js** — compatible ONNX models that work on more devices

## Deploy on Vercel from GitHub

1. Open [Vercel](https://vercel.com) and choose **Add New → Project**.
2. Import **ian-tech1/SCHEMES**.
3. Leave the framework as **Other**. The build already writes Vercel’s output.
4. Build command: `npm run build`
5. Install command: `npm install`
6. Add the environment variables from `.env.example`, then deploy.

`DATABASE_URL` must be a Postgres database (Neon works). Without it the site still starts, but saved schemes stay on the temporary database and do not last between deploys.

## Local check

```bash
npm install
npm run dev
```

The app listens on port 8080.

## Central IAN TECH AI integration

The existing Schemes generator can use the separately deployable `apps/iantech-ai` service without changing document formats, authentication, payments, exports or saved-document storage. Configure these variables on the Schemes server only:

- `IANTECH_AI_MODE=central` enables the central service. Leave it as `local` to use the existing provider pipeline.
- `IANTECH_AI_BASE_URL` is the central service origin, without a trailing slash.
- `IANTECH_AI_API_KEY` is a scoped `ITAI_...` key with `chat:completions`; add `knowledge:search` if central knowledge collections are used.
- `IANTECH_AI_FALLBACK_LOCAL=true` keeps the existing provider pipeline available if the central service is unavailable or returns an invalid document.
- `IANTECH_AI_COLLECTION_IDS` is an optional comma-separated list of central knowledge collection UUIDs.

The central path sends the existing structured Schemes prompts through `/api/v1/chat/completions`, so the current CBE normalizers, quality gates and PDF/DOCX/ZIP exporters remain authoritative. Provider choice, quotas and usage accounting are handled centrally. Do not place `IANTECH_AI_API_KEY` in browser code, APKs or committed files.
