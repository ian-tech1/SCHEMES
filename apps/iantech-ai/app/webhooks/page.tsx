"use client";
import { useCallback, useEffect, useState } from "react";
type Endpoint = { id: number; url: string; events: string[]; enabled: boolean };
type Delivery = { id: number; endpoint_id: number; event: string; status: string; attempts: number; last_status?: number; last_error?: string };
export default function WebhooksPage() {
  const [endpoints, setEndpoints] = useState<Endpoint[]>([]); const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [url, setUrl] = useState(""); const [events, setEvents] = useState("billing.payment_succeeded, usage.threshold");
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/admin/webhooks", { cache: "no-store" }); const d = await r.json().catch(() => ({}));
    if (r.ok) { setEndpoints(d.data.endpoints); setDeliveries(d.data.deliveries); if (d.note) setMessage(d.note); }
    else setMessage(d.error?.message || "Sign in as admin to manage webhooks.");
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function create() {
    const r = await fetch("/api/admin/webhooks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, events: events.split(",").map((s) => s.trim()).filter(Boolean) }) });
    const d = await r.json().catch(() => ({}));
    setMessage(r.ok ? `Endpoint created. Signing secret (shown once): ${d.data.secret}` : d.error?.message || "Failed.");
    if (r.ok) { setUrl(""); void load(); }
  }
  async function act(id: number, body: object) {
    const r = await fetch("/api/admin/webhooks", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, ...body }) });
    const d = await r.json().catch(() => ({})); setMessage(JSON.stringify(d.data || d.error || {})); void load();
  }
  return <div className="content"><div className="page-heading"><div><div className="eyebrow">INTEGRATIONS</div><h1>Webhooks</h1><p>Outbound signed events with delivery log and retries (3 attempts, then hourly retry marker).</p></div></div>
    {message && <div className="alert" style={{ marginBottom: 14, wordBreak: "break-all" }}>{message}</div>}
    <section className="card card-pad" style={{ marginBottom: 14 }}><div className="stack">
      <div className="field"><label>Endpoint URL (https)</label><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-app.example.com/hooks/iantech" /></div>
      <div className="field"><label>Events (comma separated, blank = all)</label><input value={events} onChange={(e) => setEvents(e.target.value)} /></div>
      <button className="btn btn-primary" onClick={create} disabled={!url}>Create endpoint</button>
    </div></section>
    <section className="card card-pad" style={{ marginBottom: 14 }}><h2>Endpoints</h2>
      {endpoints.length ? endpoints.map((e) => <div key={e.id} className="list-row"><div className="row-main"><div><strong>{e.url}</strong><small>{(e.events || []).join(", ") || "all events"} · {e.enabled ? "enabled" : "disabled"}</small></div></div>
        <span className="inline-actions"><button className="btn btn-quiet btn-sm" onClick={() => act(e.id, { action: "test" })}>Send test</button>
        <button className="btn btn-quiet btn-sm" onClick={() => act(e.id, { enabled: !e.enabled })}>{e.enabled ? "Disable" : "Enable"}</button></span></div>)
      : <div className="empty"><strong>No webhook endpoints yet</strong><p>Create one above to receive signed billing/usage events.</p></div>}
    </section>
    <section className="card card-pad"><h2>Recent deliveries</h2>
      {deliveries.length ? deliveries.map((d) => <div key={d.id} className="list-row"><div className="row-main"><div><strong>{d.event}</strong><small>endpoint {d.endpoint_id} · {d.status} · attempts {d.attempts}{d.last_status ? ` · HTTP ${d.last_status}` : ""}{d.last_error ? ` · ${d.last_error}` : ""}</small></div></div></div>)
      : <div className="empty"><strong>No deliveries yet</strong><p>Send a test event to see the log here.</p></div>}
    </section></div>;
}
