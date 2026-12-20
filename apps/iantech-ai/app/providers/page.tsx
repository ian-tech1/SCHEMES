"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, LockKeyhole, Plus, RotateCcw, Trash2 } from "lucide-react";

type Provider = { id: number; provider: string; label: string; base_url: string; models: string | string[]; default_model: string; enabled: number; failover_priority: number };

export default function ProvidersPage() {
  const [items, setItems] = useState<Provider[]>([]);
  const [label, setLabel] = useState("OpenAI");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [models, setModels] = useState("gpt-4o-mini");
  const [defaultModel, setDefaultModel] = useState("gpt-4o-mini");
  const [failoverPriority, setFailoverPriority] = useState("100");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(() => fetch("/api/admin/providers", { cache: "no-store" }).then(async (response) => {
    const data = await response.json(); if (!response.ok) throw new Error(data.error?.message || "Admin sign-in required."); setItems(data.data);
  }).catch((error) => setMessage(error.message)), []);
  useEffect(() => { void load(); }, [load]);

  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/admin/providers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "openai-compatible", label, baseUrl, apiKey, models: models.split(/[\n,]/).map((value) => value.trim()).filter(Boolean), defaultModel, failoverPriority: Number(failoverPriority) }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error?.message || "Provider configuration failed.");
      setApiKey(""); setMessage(data.message); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Provider configuration failed."); }
    finally { setBusy(false); }
  }

  async function toggle(provider: Provider) {
    const response = await fetch(`/api/admin/providers/${provider.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: !provider.enabled }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) setMessage(data.error?.message || "Update failed."); else await load();
  }

  async function remove(id: number) {
    if (!window.confirm("Remove this provider? Profiles using it will lose their provider selection.")) return;
    const response = await fetch(`/api/admin/providers/${id}`, { method: "DELETE" }); const data = await response.json();
    if (!response.ok) setMessage(data.error?.message || "Remove failed."); else await load();
  }

  return <div className="content">
    <div className="page-heading"><div><div className="eyebrow">UPSTREAM CONNECTIONS</div><h1>Providers & models</h1><p>Add your own provider credential. It is encrypted at rest, never returned by the API, and never shared with platform API key users.</p></div><span className="pill"><LockKeyhole size={13} /> AES-GCM encrypted</span></div>
    {message && <div className="alert" style={{ marginBottom: 14 }}>{message}</div>}
    <div className="dashboard-grid">
      <section className="card card-pad"><div className="card-title"><div><h2>Connect a compatible provider</h2><p>This release implements the OpenAI-compatible chat-completions contract.</p></div><Bot size={18} /></div>
        <form className="stack" onSubmit={save}>
          <div className="form-grid"><div className="field"><label htmlFor="provider-label">Provider label</label><input id="provider-label" value={label} onChange={(event) => setLabel(event.target.value)} required /></div><div className="field"><label htmlFor="provider-url">API base URL</label><input id="provider-url" type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} required /><span className="field-help">HTTPS only. Private, internal and redirecting endpoints are blocked.</span></div></div>
          <div className="field"><label htmlFor="provider-key">Upstream API key</label><input id="provider-key" type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} required minLength={12} /><span className="field-help">Enter the key issued by the upstream provider, for example OpenAI. Do not enter an ITAI_ platform key here. Sent over HTTPS to the server and encrypted using AI_APP_SECRET.</span></div>
          <div className="form-grid"><div className="field"><label htmlFor="provider-models">Enabled model IDs</label><textarea id="provider-models" value={models} onChange={(event) => setModels(event.target.value)} placeholder="gpt-4o-mini, gpt-4o" /></div><div className="field"><label htmlFor="provider-default">Default model ID</label><input id="provider-default" value={defaultModel} onChange={(event) => setDefaultModel(event.target.value)} required /><span className="field-help">The default must match an ID in the enabled model list.</span></div></div>
          <div className="field"><label htmlFor="failover-priority">Failover priority</label><input id="failover-priority" type="number" min={1} max={1000} step={1} value={failoverPriority} onChange={(event) => setFailoverPriority(event.target.value)} required /><span className="field-help">Lower numbers are attempted first. If a provider is unavailable, the next enabled provider that supports the requested model is tried.</span></div>
          <button className="btn btn-primary" disabled={busy}><Plus size={14} />{busy ? "Saving…" : "Save provider"}</button>
        </form>
      </section>
      <section className="card card-pad"><div className="card-title"><div><h2>Provider readiness</h2><p>Secrets stay server-side; connection is verified on use.</p></div><button className="btn btn-quiet" onClick={load}><RotateCcw size={14} /></button></div>
        {items.length ? items.map((provider) => <div className="list-row" key={provider.id}><div className="row-main"><span className="row-icon"><Bot size={15} /></span><div><strong>{provider.label}</strong><small>{provider.provider} · {provider.default_model} · priority {provider.failover_priority} · provider_id {provider.id}</small></div></div><div style={{ display: "flex", alignItems: "center", gap: 8 }}><span className={`pill ${provider.enabled ? "" : "pill-muted"}`}>{provider.enabled ? "Enabled" : "Paused"}</span><button className="btn btn-quiet" onClick={() => toggle(provider)}>{provider.enabled ? "Pause" : "Enable"}</button><button className="btn btn-danger" aria-label={`Remove ${provider.label}`} onClick={() => remove(provider.id)}><Trash2 size={14} /></button></div></div>) : <div className="empty"><Bot size={22} /><strong>No provider connections</strong><p>Add your own provider credential to enable model requests.</p></div>}
        <div className="alert" style={{ marginTop: 14 }}>No real upstream provider request will be made until you configure your own key.</div>
      </section>
    </div>
  </div>;
}
