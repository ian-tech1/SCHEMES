import { createFileRoute } from "@tanstack/react-router";

/** Free Muse return webhook. Each job has its own one-job token; no paid API is used. */
export const Route = createFileRoute("/api/muse-notes/webhook")({
  server: { handlers: {
    GET: async () => Response.json({ ok: true, service: "muse-notes-webhook", free: true }),
    POST: async ({ request }) => { try { const body = await request.json(); const { completeMuseNoteJob } = await import("@/lib/muse-notes.server"); await completeMuseNoteJob(String(body.jobId || body.id || ""), String(body.token || request.headers.get("x-muse-token") || ""), String(body.markdown || body.notes || body.result || ""), String(body.status || "completed"), String(body.error || "")); return Response.json({ ok: true, status: "completed" }); } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Webhook failed." }, { status: 400 }); } },
  } },
});
