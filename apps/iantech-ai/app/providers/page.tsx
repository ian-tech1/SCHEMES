"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Bot, LockKeyhole, Plus, Radar, RotateCcw, SearchCheck, Trash2 } from "lucide-react";
import { PROVIDER_PRESETS } from "@/lib/providers/presets";

type ModelMeta = {
  model: string; displayName?: string; tasks: string[]; pricing: { inputPerMillion?: number; outputPerMillion?: number; embeddingPerMillion?: number; imagePerUnit?: number };
  priority: number; isDefault: boolean; enabled: boolean; source: string;
};
type Provider = {
  id: number; provider: string; label: string; base_url: string; models: string[]; default_model: string;
  enabled: number; failover_priority: number; config: Record<string, unknown>; model_meta: ModelMeta[];
  health: { status: string; lastCheckedAt: string | null; lastError: string; avgLatencyMs: number | null; totalRequests: number; totalErrors: number; errorRate: number; cooldownUntil: string | null };
};

type ModelRow = { model: string; task: string; inputPrice: string; outputPrice: string; priority: string };

const TASK_OPTIONS = ["chat", "embedding", "image", "document"];

export default function ProvidersPage() {
  const [items, setItems] = useState<Provider[]>([]);
  const [presetId, setPresetId] = useState("openai");
  const [providerType, setProviderType] = useState("openai-compatible");
  const [label, setLabel] = useState("OpenAI");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [modelRows, setModelRows] = useState<ModelRow[]>([{ model: "gpt-4o-mini", task: "chat", inputPrice: "", outputPrice: "", priority: "100" }]);
  const [defaultModel, setDefaultModel] = useState("gpt-4o-mini");
  const [failoverPriority, setFailoverPriority] = useState("100");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [discovered, setDiscovered] = useState<{ id: string; displayName?: string }[]>([]);

  const preset = useMemo(() => PROVIDER_PRESETS.find((entry) => entry.id === presetId), [presetId]);

  const load = useCallback(() => fetch("/api/admin/providers", { cache: "no-store" }).then(async (response) => {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "Admin sign-in required.");
    setItems(data.data);
  }).catch((error) => setMessage(error.message)), []);
  useEffect(() => { void load(); }, [load]);

  function applyPreset(id: string) {
    setPresetId(id);
    const next = PROVIDER_PRESETS.find((entry) => entry.id === id);
    if (!next) return;
    setProviderType(next.type);
    setLabel(next.label.replace(/ \(.*\)$/, ""));
    setBaseUrl(next.baseUrl);
    setEditingId(null);
    setDiscovered([]);
    if (next.exampleModels.length) {
      setModelRows(next.exampleModels.map((model) => ({ model, task: model.includes("embed") ? "embedding" : "chat", inputPrice: "", outputPrice: "", priority: "100" })));
      setDefaultModel(next.exampleModels[0]);
    }
  }

  function payload() {
    const models = modelRows.map((row) => row.model.trim()).filter(Boolean);
    return {
      provider: providerType,
      label,
      baseUrl,
      ...(apiKey ? { apiKey } : {}),
      models,
      defaultModel,
      failoverPriority: Number(failoverPriority),
      modelMeta: modelRows.filter((row) => row.model.trim()).map((row) => ({
        model: row.model.trim(),
        tasks: row.task === "chat" ? ["chat", "document"] : [row.task],
        pricing: {
          ...(row.inputPrice ? { inputPerMillion: Number(row.inputPrice) } : {}),
          ...(row.outputPrice ? { outputPerMillion: Number(row.outputPrice) } : {}),
        },
        priority: Number(row.priority) || 100,
        isDefault: row.model.trim() === defaultModel,
        enabled: true,
      })),
    };
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save"); setMessage("");
    try {
      const response = await fetch(editingId ? `/api/admin/providers/${editingId}` : "/api/admin/providers", {
        method: editingId ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Provider configuration failed.");
      setApiKey("");
      setMessage(editingId ? "Provider updated. Leave the key blank to keep the saved credential." : data.message);
      setEditingId(null);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Provider configuration failed.");
    } finally { setBusy(""); }
  }

  async function testUnsaved() {
    setBusy("test"); setMessage("");
    try {
      const response = await fetch("/api/admin/providers/test", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload(), probe: "models", discover: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Test failed.");
      const result = data.data;
      if (result.models) setDiscovered(result.models);
      setMessage(result.ok
        ? `Connection OK in ${result.latencyMs}ms — ${result.modelsFound ?? result.models?.length ?? 0} models available upstream.`
        : `Connection failed (${result.error?.status}): ${result.error?.message}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Test failed.");
    } finally { setBusy(""); }
  }

  async function providerAction(provider: Provider, action: "test" | "discover" | "toggle" | "remove") {
    setBusy(`${action}-${provider.id}`); setMessage("");
    try {
      if (action === "toggle") {
        const response = await fetch(`/api/admin/providers/${provider.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: !provider.enabled }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error?.message || "Update failed.");
      } else if (action === "remove") {
        if (!window.confirm(`Remove ${provider.label}? Profiles using it will lose their provider selection.`)) return;
        const response = await fetch(`/api/admin/providers/${provider.id}`, { method: "DELETE" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Remove failed.");
      } else if (action === "test") {
        const response = await fetch(`/api/admin/providers/${provider.id}/test`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ probe: "models" }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Test failed.");
        const result = data.data;
        setMessage(result.ok
          ? `${provider.label}: connection OK in ${result.latencyMs}ms, ${result.modelsFound} models upstream.`
          : `${provider.label}: connection failed (${result.error?.status}): ${result.error?.message}`);
      } else {
        const response = await fetch(`/api/admin/providers/${provider.id}/discover`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sync: true, enable: false }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Discovery failed.");
        setDiscovered(data.data.models);
        setMessage(`${provider.label}: discovered ${data.data.found} models, synced metadata for ${data.data.synced}. Tick models below to add them to the form, or edit the provider.`);
      }
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Action failed.");
    } finally { setBusy(""); }
  }

  function edit(provider: Provider) {
    setEditingId(provider.id);
    setProviderType(provider.provider);
    setLabel(provider.label);
    setBaseUrl(provider.base_url);
    setApiKey("");
    setDefaultModel(provider.default_model);
    setFailoverPriority(String(provider.failover_priority));
    setModelRows(provider.model_meta.map((meta) => ({
      model: meta.model,
      task: meta.tasks.includes("embedding") && !meta.tasks.includes("chat") ? "embedding" : meta.tasks.includes("image") && !meta.tasks.includes("chat") ? "image" : "chat",
      inputPrice: meta.pricing.inputPerMillion?.toString() || "",
      outputPrice: meta.pricing.outputPerMillion?.toString() || "",
      priority: String(meta.priority),
    })));
    setMessage(`Editing ${provider.label}. Leave the API key blank to keep the saved credential.`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function addDiscovered(modelId: string) {
    if (modelRows.some((row) => row.model === modelId)) return;
    setModelRows((rows) => [...rows, { model: modelId, task: modelId.includes("embed") ? "embedding" : "chat", inputPrice: "", outputPrice: "", priority: "100" }]);
  }

  const updateRow = (index: number, patch: Partial<ModelRow>) =>
    setModelRows((rows) => rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));

  return <div className="content">
    <div className="page-heading"><div><div className="eyebrow">UPSTREAM CONNECTIONS</div><h1>Providers & models</h1><p>Connect OpenAI-compatible providers (OpenAI, DeepSeek, Groq, OpenRouter, custom), Anthropic Claude, or Google Gemini. Credentials are encrypted at rest and never returned by the API.</p></div><span className="pill"><LockKeyhole size={13} /> AES-GCM encrypted</span></div>
    {message && <div className="alert" style={{ marginBottom: 14 }}>{message}</div>}
    <section className="card card-pad" style={{ marginBottom: 14 }} aria-label="Provider onboarding wizard">
      <div className="card-title"><div><h2>Connect in 4 steps</h2><p>1 Pick a preset below · 2 Paste the upstream key · 3 Test connection &amp; discover models · 4 Choose the default model and save. Keys are encrypted and never shown again.</p></div></div>
      <div className="inline-actions">{PROVIDER_PRESETS.map((entry) => <button key={entry.id} type="button" className={`btn btn-sm ${presetId === entry.id ? "btn-accent" : "btn-quiet"}`} onClick={() => applyPreset(entry.id)}>{entry.label.replace(/ \(.*\)$/, "")}</button>)}</div>
      {!items.length && <div className="empty"><strong>No provider connected yet</strong><p>Generation, chat and embeddings stay honestly unavailable until one provider passes its connection test.</p></div>}
    </section>
    <div className="dashboard-grid">
      <section className="card card-pad"><div className="card-title"><div><h2>{editingId ? `Edit ${label}` : "Connect a provider"}</h2><p>Test the connection and discover models before saving. Lower priority runs first; failures retry, then fall back.</p></div><Bot size={18} /></div>
        <form className="stack" onSubmit={save}>
          <div className="form-grid">
            <div className="field"><label htmlFor="provider-preset">Preset</label>
              <select id="provider-preset" value={presetId} onChange={(event) => applyPreset(event.target.value)}>
                {PROVIDER_PRESETS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
              </select>
              <span className="field-help">Adapter: {providerType}</span>
            </div>
            <div className="field"><label htmlFor="provider-label">Provider label</label><input id="provider-label" value={label} onChange={(event) => setLabel(event.target.value)} required /></div>
          </div>
          <div className="field"><label htmlFor="provider-url">API base URL</label><input id="provider-url" type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} required /><span className="field-help">HTTPS only. Private, internal and redirecting endpoints are blocked (SSRF-pinned egress).</span></div>
          <div className="field"><label htmlFor="provider-key">Upstream API key{editingId ? " (blank keeps saved key)" : ""}</label>
            <input id="provider-key" type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} required={!editingId} minLength={editingId && !apiKey ? undefined : 12} placeholder={preset?.keyHint || "Upstream provider key"} />
            <span className="field-help">Never enter an ITAI_ platform key here. Sent over HTTPS and encrypted using AI_APP_SECRET.</span>
          </div>
          <div className="field"><label>Models, task routing & pricing (USD per 1M tokens)</label>
            <div className="stack" style={{ gap: 8 }}>
              {modelRows.map((row, index) => <div key={index} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr 70px 32px", gap: 6, alignItems: "center" }}>
                <input aria-label="Model ID" value={row.model} onChange={(event) => updateRow(index, { model: event.target.value })} placeholder="model-id" />
                <select aria-label="Task" value={row.task} onChange={(event) => updateRow(index, { task: event.target.value })}>
                  {TASK_OPTIONS.map((task) => <option key={task} value={task}>{task}</option>)}
                </select>
                <input aria-label="Input price per 1M" type="number" min={0} step="any" value={row.inputPrice} onChange={(event) => updateRow(index, { inputPrice: event.target.value })} placeholder="in $/1M" />
                <input aria-label="Output price per 1M" type="number" min={0} step="any" value={row.outputPrice} onChange={(event) => updateRow(index, { outputPrice: event.target.value })} placeholder="out $/1M" />
                <input aria-label="Model priority" type="number" min={1} max={1000} value={row.priority} onChange={(event) => updateRow(index, { priority: event.target.value })} title="Model priority (lower first)" />
                <button type="button" className="btn btn-danger" aria-label="Remove model" onClick={() => setModelRows((rows) => rows.filter((_, position) => position !== index))}><Trash2 size={13} /></button>
              </div>)}
            </div>
            <button type="button" className="btn btn-quiet" style={{ marginTop: 8 }} onClick={() => setModelRows((rows) => [...rows, { model: "", task: "chat", inputPrice: "", outputPrice: "", priority: "100" }])}><Plus size={13} /> Add model</button>
            <span className="field-help">Pricing powers cost-aware routing (routing: &quot;cost&quot;) and cost reporting. Leave blank if unknown.</span>
          </div>
          {discovered.length > 0 && <div className="field"><label>Discovered upstream models ({discovered.length}) — click to add</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 160, overflowY: "auto" }}>
              {discovered.slice(0, 120).map((model) => <button type="button" key={model.id} className="pill" onClick={() => addDiscovered(model.id)} title={model.displayName || model.id}>{model.id}</button>)}
            </div>
          </div>}
          <div className="form-grid">
            <div className="field"><label htmlFor="provider-default">Default model</label>
              <select id="provider-default" value={defaultModel} onChange={(event) => setDefaultModel(event.target.value)}>
                {modelRows.map((row) => row.model.trim()).filter(Boolean).map((model) => <option key={model} value={model}>{model}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="failover-priority">Failover priority</label><input id="failover-priority" type="number" min={1} max={1000} step={1} value={failoverPriority} onChange={(event) => setFailoverPriority(event.target.value)} required /><span className="field-help">Lower numbers are attempted first across providers.</span></div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn-primary" disabled={busy === "save"}><Plus size={14} />{busy === "save" ? "Saving…" : editingId ? "Save changes" : "Save provider"}</button>
            <button type="button" className="btn btn-quiet" disabled={busy === "test" || !apiKey} onClick={testUnsaved}><SearchCheck size={14} />{busy === "test" ? "Testing…" : "Test + discover"}</button>
            {editingId && <button type="button" className="btn btn-quiet" onClick={() => { setEditingId(null); applyPreset(presetId); }}>Cancel edit</button>}
          </div>
        </form>
      </section>
      <section className="card card-pad"><div className="card-title"><div><h2>Configured providers</h2><p>Health, latency and error stats from real traffic and probes.</p></div><button className="btn btn-quiet" onClick={load} aria-label="Refresh"><RotateCcw size={14} /></button></div>
        {items.length ? items.map((provider) => <div className="list-row" key={provider.id} style={{ alignItems: "flex-start" }}>
          <div className="row-main"><span className="row-icon"><Bot size={15} /></span><div>
            <strong>{provider.label}</strong>
            <small>{provider.provider} · {provider.default_model} · priority {provider.failover_priority} · provider_id {provider.id} · {provider.models.length} models</small>
            <small>
              {provider.health.totalRequests} requests · {Math.round(provider.health.errorRate * 100)}% errors
              {provider.health.avgLatencyMs !== null ? ` · avg ${provider.health.avgLatencyMs}ms` : ""}
              {provider.health.cooldownUntil && new Date(provider.health.cooldownUntil).getTime() > Date.now() ? ` · cooldown until ${new Date(provider.health.cooldownUntil).toLocaleTimeString()}` : ""}
            </small>
            {provider.health.lastError && <small style={{ color: "var(--danger, #b91c1c)" }}>Last error: {provider.health.lastError.slice(0, 160)}</small>}
          </div></div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <span className={`pill ${provider.enabled ? "" : "pill-muted"}`}>{provider.enabled ? provider.health.status : "Paused"}</span>
            <button className="btn btn-quiet" disabled={busy !== ""} onClick={() => providerAction(provider, "test")}>Test</button>
            <button className="btn btn-quiet" disabled={busy !== ""} onClick={() => providerAction(provider, "discover")}><Radar size={13} /> Discover</button>
            <button className="btn btn-quiet" onClick={() => edit(provider)}>Edit</button>
            <button className="btn btn-quiet" disabled={busy !== ""} onClick={() => providerAction(provider, "toggle")}>{provider.enabled ? "Pause" : "Enable"}</button>
            <button className="btn btn-danger" aria-label={`Remove ${provider.label}`} disabled={busy !== ""} onClick={() => providerAction(provider, "remove")}><Trash2 size={14} /></button>
          </div>
        </div>) : <div className="empty"><Bot size={22} /><strong>No provider connections</strong><p>Add your own provider credential to enable model requests.</p></div>}
        <div className="alert" style={{ marginTop: 14 }}>No real upstream request is made until you configure your own key. Test probes list models (no token spend) unless a chat probe is requested via the API.</div>
      </section>
    </div>
  </div>;
}
