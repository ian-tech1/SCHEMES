import { createFileRoute } from "@tanstack/react-router";

const owner = (request: Request) => (request.headers.get("x-muse-owner") || "").trim().slice(0, 120);
const fail = (error: unknown, status = 400) => Response.json({ error: error instanceof Error ? error.message : "Request failed." }, { status });

export const Route = createFileRoute("/api/muse-notes")({
  server: { handlers: {
    GET: async ({ request }) => { const ownerKey = owner(request); if (!ownerKey) return fail(new Error("Missing owner."), 401); try { const { listMuseNoteJobs } = await import("@/lib/muse-notes.server"); return Response.json({ jobs: await listMuseNoteJobs(ownerKey) }); } catch (error) { return fail(error, 500); } },
    POST: async ({ request }) => { const ownerKey = owner(request); if (!ownerKey) return fail(new Error("Missing owner."), 401); try { const body = await request.json(); const lib = await import("@/lib/muse-notes.server"); if (body.action === "sent") { await lib.markMuseNoteSent(ownerKey, String(body.jobId || "")); return Response.json({ ok: true }); } const result = await lib.createMuseNoteJob(ownerKey, body, new URL(request.url).origin); return Response.json(result, { status: 201 }); } catch (error) { return fail(error); } },
  } },
});
