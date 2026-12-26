import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { apiCategories, apiEndpoints } from "@/lib/api-catalogue";
import { JUNEX_PLANS, formatDailyLimit, formatJunexPrice, formatRateLimit } from "@/lib/junex-plans";

const curlExample = `curl -X POST "$IANTECH_AI_BASE_URL/api/v1/generate" \\
  -H "Authorization: Bearer $IANTECH_AI_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"type":"lesson-plan","subject":"Science","grade":"Grade 6","term":"Term 1","instructions":"Include inclusive activities."}'`;

const jsExample = `// Server-side only (Node 18+). Never ship the key in browser/mobile code.
const response = await fetch(process.env.IANTECH_AI_BASE_URL + "/api/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": "Bearer " + process.env.IANTECH_AI_API_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    messages: [{ role: "user", content: "Explain fractions to a Grade 6 learner." }],
    // Optional knowledge grounding (key also needs knowledge:search):
    collection_ids: [process.env.IANTECH_AI_COLLECTION_ID],
    task_type: "lesson-plan",
  }),
});
if (!response.ok) throw new Error("IAN TECH AI " + response.status + ": " + await response.text());
const data = await response.json();
console.log(data.choices[0].message.content);
console.log("Sources:", data.sources ?? []); // citations when grounded`;

const pythonExample = `import os, requests

response = requests.post(
    os.environ["IANTECH_AI_BASE_URL"] + "/api/v1/knowledge/chat",
    headers={"Authorization": "Bearer " + os.environ["IANTECH_AI_API_KEY"]},
    json={
        "query": "What does the assessment policy say about moderation?",
        "collectionIds": [os.environ["IANTECH_AI_COLLECTION_ID"]],
        "taskType": "general",
    },
    timeout=120,
)
response.raise_for_status()
data = response.json()
print(data["answer"])
for citation in data["citations"]:
    print(f"[{citation['index']}] {citation['reference']}")`;

const androidExample = `// Android (Java) — call YOUR backend, which holds the ITAI_ key and
// forwards to IAN TECH AI. Never embed the key in the APK: anyone can
// extract it. If you must call directly for a prototype, use a scoped,
// quota-limited key and rotate it before release.
RequestBody body = RequestBody.create(
    "{\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Explain fractions\\"}]}",
    MediaType.get("application/json"));
Request request = new Request.Builder()
    .url(BuildConfig.AI_PROXY_URL + "/api/v1/chat/completions")
    .header("Authorization", "Bearer " + sessionToken) // your app session
    .post(body)
    .build();
try (Response response = client.newCall(request).execute()) {
    if (!response.isSuccessful()) throw new IOException("HTTP " + response.code());
    JSONObject json = new JSONObject(response.body().string());
    String answer = json.getJSONArray("choices")
        .getJSONObject(0).getJSONObject("message").getString("content");
}`;

const schemesExample = `// Schemes root app (server route / API handler only):
//   IANTECH_AI_BASE_URL=https://iantech-ai.vercel.app
//   IANTECH_AI_API_KEY=ITAI_...        (server-only env var, least privilege)
//   IANTECH_AI_COLLECTION_ID=<uuid>    (optional knowledge collection)
export async function generateScheme(input) {
  const response = await fetch(process.env.IANTECH_AI_BASE_URL + "/api/v1/generate", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + process.env.IANTECH_AI_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      type: "scheme",
      grade: input.grade, subject: input.subject,
      strand: input.strand, term: input.term, weeks: input.weeks,
      lessonsPerWeek: input.lessonsPerWeek,
      collectionIds: [process.env.IANTECH_AI_COLLECTION_ID],
      instructions: "Kenyan CBC context; flag anything a teacher must verify.",
    }),
  });
  if (!response.ok) throw new Error("IAN TECH AI generation failed: " + response.status);
  const data = await response.json(); // { id, document, sources, usage, ... }
  return data; // render data.document.sections; keep data.id for export
}
// Export later: GET /api/v1/documents/{id}/export?format=docx|pdf|xlsx
// Health check: GET /api/v1/health · Usage: GET /api/v1/usage (usage:read)`;

const explorerCurlExample = `# API Explorer data: the public catalogue needs no key…
curl "$IANTECH_AI_BASE_URL/api/catalogue"

# …and the model list behind the Explorer needs a models:read key.
curl "$IANTECH_AI_BASE_URL/api/v1/models?task=chat" \\
  -H "Authorization: Bearer $IANTECH_AI_API_KEY"

# Service readiness (public, used by the Status page):
curl "$IANTECH_AI_BASE_URL/api/v1/health"`;

const botsJsExample = `// Bots: your bot server (e.g. a WhatsApp bot) calls IAN TECH AI
// server-to-server. The ITAI_ key stays on the bot server, never in a client.
export async function botReply(userMessage, history = []) {
  const response = await fetch(process.env.IANTECH_AI_BASE_URL + "/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + process.env.IANTECH_AI_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messages: [
        { role: "system", content: "You are a helpful school assistant. Keep replies short." },
        ...history,
        { role: "user", content: userMessage },
      ],
    }),
  });
  if (response.status === 429) {
    // Junex daily/rate limit reached — tell the user, retry after the delay.
    const retryAfter = Number(response.headers.get("retry-after") || 60);
    return "I have reached today's limit. Please try again in about " +
      Math.ceil(retryAfter / 60) + " minute(s), or ask the admin to upgrade the plan.";
  }
  if (!response.ok) throw new Error("IAN TECH AI " + response.status);
  const data = await response.json();
  return data.choices[0].message.content;
}`;

const pricingPythonExample = `import os, requests

# Junex plans (KES/month): Free 0 -> 50 req/day · Pro 350 -> 10,000 req/day
# Enterprise 1,500 -> unlimited. Check live usage for your key any time:
response = requests.get(
    os.environ["IANTECH_AI_BASE_URL"] + "/api/v1/usage",
    headers={"Authorization": "Bearer " + os.environ["IANTECH_AI_API_KEY"]},
    timeout=30,
)
response.raise_for_status()
usage = response.json()
print(usage)  # totals, limits and remaining quota for this key

# On HTTP 429 you have hit the plan's daily or per-minute limit:
# honour Retry-After, then upgrade at /pricing if it keeps happening.`;

export default function DocsPage() {
  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">INTEGRATION GUIDE · API V1</div>
          <h1>Build with IAN TECH AI.</h1>
          <p>
            Versioned REST endpoints for chat, Responses, CBC document generation, knowledge (RAG)
            retrieval with citations, documents/exports, keys, billing, usage and analytics.
            Call from trusted server-side clients; never expose a key in browser or mobile code.
          </p>
        </div>
        <span className="pill"><ShieldCheck size={13} /> Bearer API key</span>
      </div>

      <section className="card card-pad">
        <div className="card-title"><div><h2>Authentication, CORS and errors</h2><p>How every integration should behave</p></div></div>
        <div className="stack" style={{ color: "var(--muted)", lineHeight: 1.8, fontSize: 12 }}>
          <p style={{ margin: 0 }}>
            Protected endpoints require <code>Authorization: Bearer ITAI_…</code> (or <code>x-api-key</code>) with the
            scope listed below. Keys are scoped, quota-controlled (daily requests + monthly tokens), expirable and
            revocable from <Link href="/keys" style={{ fontWeight: 700 }}>API keys</Link>. The full secret is shown once.
          </p>
          <p style={{ margin: 0 }}>
            <strong>CORS:</strong> <code>/api/v1/*</code> and <code>/v1/*</code> allow any origin
            (<code>Access-Control-Allow-Origin: *</code>) <em>without credentials</em> — authentication is the bearer
            header, never cookies — so browser and mobile SDKs can call the API. That openness does not make a leaked
            key safe: keep keys server-side, scope them tightly, and rotate on suspicion.
          </p>
          <p style={{ margin: 0 }}>
            <strong>Errors</strong> use <code>{"{ error: { message, code, type } }"}</code>: 400 invalid input,
            401 missing/invalid/revoked/expired key, 403 missing scope, 404 not found (or not yours),
            409 duplicate (e.g. identical knowledge upload), 429 quota/rate limit (see <code>Retry-After</code>),
            5xx provider/service failure. Responses carry <code>x-request-id</code> for support.
          </p>
        </div>
      </section>

      <section className="card card-pad" style={{ marginTop: 15 }}>
        <div className="card-title">
          <div><h2>Complete endpoint reference</h2><p>{apiEndpoints.length} endpoints across {apiCategories.length} groups. Machine-readable version: <code>GET /api/catalogue</code>.</p></div>
        </div>
        {apiCategories.map((category) => {
          const endpoints = apiEndpoints.filter((endpoint) => endpoint.category === category.id);
          if (!endpoints.length) return null;
          return (
            <div key={category.id} style={{ marginBottom: 18 }}>
              <h3 style={{ fontSize: 13, margin: "0 0 4px" }}>{category.name}</h3>
              <p className="field-help" style={{ marginBottom: 8 }}>{category.blurb}</p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Method</th><th>Path</th><th>Required scope</th><th>Purpose</th></tr></thead>
                  <tbody>
                    {endpoints.map((endpoint) => (
                      <tr key={`${endpoint.method}-${endpoint.path}`}>
                        <td><span className="pill">{endpoint.method}</span></td>
                        <td><code>{endpoint.path}</code></td>
                        <td>{endpoint.scope === "Public" ? <span className="pill pill-muted">Public</span> : <code>{endpoint.scope}</code>}</td>
                        <td>{endpoint.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </section>

      <section className="card card-pad" style={{ marginTop: 15 }}>
        <div className="card-title"><div><h2>Code examples</h2><p>Same bearer pattern everywhere</p></div></div>
        <div className="stack">
          <details className="doc-section" open>
            <summary>cURL — generate a lesson plan</summary>
            <pre className="doc-output">{curlExample}</pre>
            <p className="field-help" style={{ marginTop: 10 }}>
              Document types: <code>scheme</code>, <code>lesson-plan</code>, <code>notes</code>, <code>revision</code>,{" "}
              <code>examination</code>, <code>marking-scheme</code>, <code>report</code>, <code>school-document</code>.
            </p>
          </details>
          <details className="doc-section">
            <summary>JavaScript / TypeScript (server) — grounded chat with sources</summary>
            <pre className="doc-output">{jsExample}</pre>
          </details>
          <details className="doc-section">
            <summary>Python — document chat with citations</summary>
            <pre className="doc-output">{pythonExample}</pre>
          </details>
          <details className="doc-section">
            <summary>Android (Java) — via your own backend proxy</summary>
            <pre className="doc-output">{androidExample}</pre>
          </details>
        </div>
      </section>

      <section className="card card-pad" style={{ marginTop: 15 }} id="explorer-bots-pricing">
        <div className="card-title">
          <div><h2>Explorer, Bots and Junex pricing</h2><p>Discover models, power a bot, know your limits</p></div>
        </div>
        <div className="grid-3">
          <div className="stack" style={{ color: "var(--muted)", lineHeight: 1.8, fontSize: 12 }}>
            <p style={{ margin: 0 }}>
              <strong>Explorer</strong> — browse configured models and try requests from the{" "}
              <Link href="/explorer" style={{ fontWeight: 700 }}>API Explorer</Link>. Under the hood it uses the
              public <code>GET /api/catalogue</code> and <code>GET /api/v1/models</code> (scope <code>models:read</code>).
            </p>
          </div>
          <div className="stack" style={{ color: "var(--muted)", lineHeight: 1.8, fontSize: 12 }}>
            <p style={{ margin: 0 }}>
              <strong>Bots</strong> — connect a WhatsApp or web bot from <Link href="/bots" style={{ fontWeight: 700 }}>Bots</Link>.
              Your bot server calls <code>POST /api/v1/chat/completions</code> with a scoped key; the key never
              ships in a client app.
            </p>
          </div>
          <div className="stack" style={{ color: "var(--muted)", lineHeight: 1.8, fontSize: 12 }}>
            <p style={{ margin: 0 }}>
              <strong>Pricing</strong> — Junex plans in Kenyan shillings, on the{" "}
              <Link href="/pricing" style={{ fontWeight: 700 }}>Pricing</Link> page. Live service health is on{" "}
              <Link href="/status" style={{ fontWeight: 700 }}>Status</Link>; country/theme preferences are in{" "}
              <Link href="/settings" style={{ fontWeight: 700 }}>Settings</Link>.
            </p>
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table>
            <thead><tr><th>Junex plan</th><th>Price</th><th>Daily limit</th><th>Rate limit</th></tr></thead>
            <tbody>
              {JUNEX_PLANS.map((plan) => (
                <tr key={plan.slug}>
                  <td><strong>{plan.name}</strong></td>
                  <td>{formatJunexPrice(plan)}{plan.priceKesPerMonth > 0 ? "/month" : ""}</td>
                  <td>{formatDailyLimit(plan)}</td>
                  <td>{formatRateLimit(plan)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="stack" style={{ marginTop: 14 }}>
          <details className="doc-section" open>
            <summary>cURL — Explorer data (catalogue, models, health)</summary>
            <pre className="doc-output">{explorerCurlExample}</pre>
          </details>
          <details className="doc-section">
            <summary>JavaScript — bot reply with Junex limit handling</summary>
            <pre className="doc-output">{botsJsExample}</pre>
          </details>
          <details className="doc-section">
            <summary>Python — check usage against your Junex plan</summary>
            <pre className="doc-output">{pricingPythonExample}</pre>
          </details>
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="card card-pad">
          <div className="card-title"><div><h2>Knowledge base (RAG)</h2><p>Ground answers in your documents</p></div></div>
          <div className="stack" style={{ color: "var(--muted)", lineHeight: 1.8, fontSize: 12 }}>
            <p style={{ margin: 0 }}>
              Upload PDF, DOCX, PPTX, XLSX, TXT, MD or CSV (≤10 MiB) into collections in the{" "}
              <Link href="/knowledge" style={{ fontWeight: 700 }}>Knowledge base</Link>. Files are chunked and,
              when an embedding model is configured (<code>EMBEDDING_MODEL</code> or a provider model containing
              “embed”), embedded for hybrid semantic + lexical retrieval; otherwise search is lexical and says so.
            </p>
            <p style={{ margin: 0 }}>
              Collections are private by default. Owners can share with named users or publish read-only to everyone;
              admins see and manage all. A <code>general</code> collection matches every task type. Duplicate uploads
              are detected by SHA-256 (409 with the existing document ID). Delete and reindex are in the UI.
            </p>
            <p style={{ margin: 0 }}>
              Use <code>POST /api/v1/knowledge/search</code> for raw cited chunks,{" "}
              <code>POST /api/v1/knowledge/chat</code> for a cited answer, or pass <code>collection_ids</code> to
              chat/generation. Source text is treated as untrusted evidence, never instructions, and citations are
              returned structured so your UI can attribute every claim.
            </p>
          </div>
        </section>
        <section className="card card-pad">
          <div className="card-title"><div><h2>Accounts, users and billing</h2><p>Who can do what</p></div></div>
          <div className="stack" style={{ color: "var(--muted)", lineHeight: 1.8, fontSize: 12 }}>
            <p style={{ margin: 0 }}>
              Anyone can register a local account (unless <code>ALLOW_REGISTRATION=false</code>), verify their email,
              reset/change their password, and self-serve their own keys, documents and collections — owner checks
              on the server enforce the scoping. Admins manage roles, suspension, verification and the audit log in{" "}
              <Link href="/users" style={{ fontWeight: 700 }}>Users &amp; account</Link>, and plans/credits/invoices in{" "}
              <Link href="/billing" style={{ fontWeight: 700 }}>Billing</Link>.
            </p>
            <p style={{ margin: 0 }}>
              Verification/reset email needs SMTP (<code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>,{" "}
              <code>SMTP_PASS</code>, <code>MAIL_FROM</code>). Without it the API honestly reports{" "}
              <code>emailDelivery: &quot;not_configured&quot;</code> and an admin can issue one-time links from Users.
            </p>
          </div>
        </section>
      </div>

      <section className="card card-pad" style={{ marginTop: 15 }}>
        <div className="card-title"><div><h2>Schemes integration guide</h2><p>Connect the Schemes CBC app server-to-server</p></div></div>
        <ol style={{ color: "var(--muted)", lineHeight: 1.9, fontSize: 12, paddingLeft: 20 }}>
          <li>In IAN TECH AI, create a least-privilege key for Schemes (e.g. <code>generate:documents</code> + <code>knowledge:search</code> + <code>usage:read</code>) with sensible daily/monthly quotas. Name it per environment so usage is attributable.</li>
          <li>Optionally upload curriculum/reference files to a knowledge collection, share it as needed, and copy its collection ID.</li>
          <li>In the Schemes app&apos;s <strong>server</strong> environment set <code>IANTECH_AI_BASE_URL</code>, <code>IANTECH_AI_API_KEY</code> and optionally <code>IANTECH_AI_COLLECTION_ID</code>. Never expose these to the browser bundle.</li>
          <li>Call <code>POST /api/v1/generate</code> (or <code>/generate/{"{type}"}</code>) from a Schemes server route, render <code>document.sections</code>, show <code>sources</code>, and keep the returned document <code>id</code> for DOCX/PDF export.</li>
          <li>Handle 429 by backing off (quota), 401/403 by alerting (key/scope problem), and provider 5xx with a teacher-friendly retry message. Log <code>x-request-id</code>, never the key.</li>
          <li>Monitor <code>GET /api/v1/usage</code> and the Analytics page; rotate the key from API keys if it is ever exposed.</li>
        </ol>
        <pre className="doc-output">{schemesExample}</pre>
      </section>

      <div className="dashboard-grid">
        <section className="card card-pad">
          <div className="card-title"><div><h2>Responsible use</h2><p>Important production notes</p></div></div>
          <div className="stack">
            <div className="alert">Generated educational and professional content is a draft. Verify curriculum alignment, facts, answer keys, marks and local requirements before use.</div>
            <div className="alert">Usage-cost figures are estimates based on model pricing and reported token counts; provider billing may differ.</div>
            <div className="alert">Provider keys and IAN TECH keys are different secrets. Never send an upstream key to your client application.</div>
          </div>
        </section>
        <section className="card card-pad" id="support">
          <div className="card-title"><div><h2>Initial setup &amp; support</h2><p>First-run checklist</p></div></div>
          <ol style={{ color: "var(--muted)", lineHeight: 1.9, fontSize: 12, paddingLeft: 20 }}>
            <li>Configure protected secrets for <code>AI_APP_SECRET</code> and <code>ADMIN_SETUP_SECRET</code>, plus <code>DATABASE_URL</code>.</li>
            <li>Run <code>npm run db:migrate</code> against the production database <em>before</em> deploying new code (the build does not migrate).</li>
            <li>Claim the first admin at <Link href="/setup">Administrator setup</Link>, then add your provider key in <Link href="/providers">Providers</Link> (encrypted before storage).</li>
            <li>Create a least-privilege key in <Link href="/keys">API keys</Link> and test from the <Link href="/playground">Playground</Link>.</li>
            <li>Optional: SMTP variables for verification/reset email, <code>EMBEDDING_MODEL</code> for semantic RAG, <code>ALLOW_REGISTRATION=false</code> to close sign-ups.</li>
            <li>Check <code>GET /api/v1/health</code> for readiness; include <code>x-request-id</code> in any support report.</li>
          </ol>
        </section>
      </div>
    </div>
  );
}
