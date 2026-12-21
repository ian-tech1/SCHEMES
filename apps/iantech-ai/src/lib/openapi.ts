import { apiEndpoints } from "@/lib/api-catalogue";
export function openApiSpec(origin = "https://iantech-ai.vercel.app") {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of apiEndpoints) {
    const path = e.path.split("?")[0];
    paths[path] ??= {};
    paths[path][e.method.toLowerCase()] = {
      summary: e.description, tags: [e.category],
      security: e.scope === "Public" ? [] : [{ bearerAuth: [] }],
      parameters: [
        ...(e.params ?? []).map((p) => ({ name: p.name, in: path.includes(`{${p.name}}`) ? "path" : "query", required: p.required, schema: { type: "string" }, example: p.example })),
        ...(e.method === "POST" ? [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string" }, description: "Replay-safe key (24h) for generation/billing POSTs." }] : []),
      ],
      responses: { "200": { description: "Success" }, "400": { description: "Invalid request" }, "401": { description: "Missing/invalid API key" }, "429": { description: "Rate/quota limit" }, "503": { description: "Provider/database not configured" } },
    };
  }
  return { openapi: "3.1.0", info: { title: "IAN TECH AI API", version: "1.0.0", description: "OpenAI-compatible AI + Kenyan CBC education generation. Bearer platform API key required except public endpoints." },
    servers: [{ url: origin }], paths,
    components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", description: "Platform API key (ITAI_…)" } } } };
}
