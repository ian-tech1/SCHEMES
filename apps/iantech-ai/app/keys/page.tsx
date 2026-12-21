"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, Plus, RotateCcw, ShieldCheck } from "lucide-react";

type KeyRow = {
  id: string; key_prefix: string; name: string; permissions: string | string[];
  requests_per_day: number; tokens_per_month: number; expires_at: string | null;
  revoked_at: string | null; last_used_at: string | null; created_at: string;
  application_id: string | null; application_name: string | null; is_active: number;
  requests_per_minute: number | null; ip_allowlist: string | string[];
  allowed_models: string | string[]; allowed_providers: string | string[];
  rotated_at: string | null;
  quota_daily_requests?: number; quota_month_tokens?: number;
};
type Application = {
  id: string; name: string; slug: string; description: string; homepage_url: string;
  status: string; active_keys: number; total_requests: number; total_tokens: number;
};
type History = {
  totals: { requests: number; failures: number; errorRate: number; totalTokens: number; estimatedCostUsd: number; avgDurationMs: number | null; lastRequestAt: string | null };
  events: { request_id: string; endpoint: string; provider: string; model: string; prompt_tokens: number; completion_tokens: number; success: number; error_code: string; duration_ms: number | null; created_at: string }[];
};

const PERMISSIONS = ["chat:completions", "generate:documents", "models:read", "usage:read", "knowledge:search", "embeddings:create", "images:generate"];

function asList(value: string | string[] | null | undefined): string[] {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
}
function splitLines(value: string): string[] {
  return value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean);
}

type KeyForm = {
  name: string; permissions: string[]; requestsPerDay: string; tokensPerMonth: string;
  requestsPerMinute: string; expiresAt: string; applicationId: string;
  ipAllowlist: string; allowedModels: string; allowedProviders: string;
};
const EMPTY_FORM: KeyForm = {
  name: "", permissions: ["generate:documents", "models:read", "usage:read"],
  requestsPerDay: "1000", tokensPerMonth: "1000000", requestsPerMinute: "",
  expiresAt: "", applicationId: "", ipAllowlist: "", allowedModels: "", allowedProviders: "",
};

function formPayload(form: KeyForm) {
  return {
    name: form.name,
    permissions: form.permissions,
    requestsPerDay: Number(form.requestsPerDay),
    tokensPerMonth: Number(form.tokensPerMonth),
    requestsPerMinute: form.requestsPerMinute ? Number(form.requestsPerMinute) : null,
    applicationId: form.applicationId || null,
    ipAllowlist: splitLines(form.ipAllowlist),
    allowedModels: splitLines(form.allowedModels),
    allowedProviders: splitLines(form.allowedProviders),
  };
}

export default function KeysPage() {
  const [items, setItems] = useState<KeyRow[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [form, setForm] = useState<KeyForm>(EMPTY_FORM);
  const [editing, setEditing] = useState<KeyRow | null>(null);
  const [editForm, setEditForm] = useState<KeyForm>(EMPTY_FORM);
  const [history, setHistory] = useState<{ key: KeyRow; data: History } | null>(null);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [appName, setAppName] = useState("");
  const [appDescription, setAppDescription] = useState("");
  const [appHomepage, setAppHomepage] = useState("");

  const load = useCallback(async () => {
    try {
      const [keysResponse, appsResponse] = await Promise.all([
        fetch("/api/admin/keys", { cache: "no-store" }),
        fetch("/api/admin/keys/applications", { cache: "no-store" }),
      ]);
      const keysData = await keysResponse.json();
      if (!keysResponse.ok) throw new Error(keysData.error?.message || "Admin sign-in required.");
      setItems(keysData.data);
      if (appsResponse.ok) setApplications((await appsResponse.json()).data);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load keys.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(action: () => Promise<void>) {
    setBusy(true); setMessage("");
    try { await action(); } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed.");
    } finally { setBusy(false); }
  }
  async function request(url: string, init?: RequestInit) {
    const response = await fetch(url, { headers: { "content-type": "application/json" }, ...init });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error?.message || "Request failed.");
    return data;
  }

  const create = (event: React.FormEvent) => {
    event.preventDefault();
    void act(async () => {
      const data = await request("/api/admin/keys", {
        method: "POST",
        body: JSON.stringify({
          ...formPayload(form),
          ...(form.expiresAt ? { expiresAt: new Date(form.expiresAt).toISOString() } : {}),
        }),
      });
      setSecret(data.data.secret);
      setForm({ ...EMPTY_FORM, applicationId: form.applicationId });
      await load();
    });
  };

  const startEdit = (key: KeyRow) => {
    setEditing(key);
    setEditForm({
      name: key.name,
      permissions: asList(key.permissions),
      requestsPerDay: String(key.requests_per_day),
      tokensPerMonth: String(key.tokens_per_month),
      requestsPerMinute: key.requests_per_minute == null ? "" : String(key.requests_per_minute),
      expiresAt: key.expires_at ? new Date(key.expires_at).toISOString().slice(0, 16) : "",
      applicationId: key.application_id || "",
      ipAllowlist: asList(key.ip_allowlist).join("\n"),
      allowedModels: asList(key.allowed_models).join("\n"),
      allowedProviders: asList(key.allowed_providers).join("\n"),
    });
  };

  const saveEdit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    void act(async () => {
      await request(`/api/admin/keys/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...formPayload(editForm),
          expiresAt: editForm.expiresAt ? new Date(editForm.expiresAt).toISOString() : null,
        }),
      });
      setNotice(`Key "${editForm.name}" updated.`);
      setEditing(null);
      await load();
    });
  };

  const rotate = (key: KeyRow) => {
    if (!window.confirm(`Rotate "${key.name}"? The current secret stops working immediately; quotas and history are kept.`)) return;
    void act(async () => {
      const data = await request(`/api/admin/keys/${key.id}/rotate`, { method: "POST" });
      setSecret(data.data.secret);
      await load();
    });
  };

  const toggleActive = (key: KeyRow) => void act(async () => {
    await request(`/api/admin/keys/${key.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: Number(key.is_active) === 0 }),
    });
    await load();
  });

  const revoke = (key: KeyRow) => {
    if (!window.confirm(`Revoke "${key.name}"? This is permanent; integrations using it stop immediately.`)) return;
    void act(async () => {
      await request(`/api/admin/keys/${key.id}`, { method: "DELETE" });
      await load();
    });
  };

  const showHistory = (key: KeyRow) => void act(async () => {
    const data = await request(`/api/admin/keys/${key.id}/history?limit=50`);
    setHistory({ key, data: data.data });
  });

  const createApplication = (event: React.FormEvent) => {
    event.preventDefault();
    void act(async () => {
      const data = await request("/api/admin/keys/applications", {
        method: "POST",
        body: JSON.stringify({ name: appName, description: appDescription, homepageUrl: appHomepage }),
      });
      setAppName(""); setAppDescription(""); setAppHomepage("");
      setForm((current) => ({ ...current, applicationId: data.data.id, name: current.name || `${data.data.name} production` }));
      setNotice(`Application "${data.data.name}" registered. Issue it a key below.`);
      await load();
    });
  };

  const toggleApplication = (app: Application) => void act(async () => {
    await request(`/api/admin/keys/applications/${app.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: app.status === "active" ? "disabled" : "active" }),
    });
    await load();
  });

  const deleteApplication = (app: Application) => {
    if (!window.confirm(`Delete application "${app.name}"? Its keys keep working but lose the assignment.`)) return;
    void act(async () => {
      await request(`/api/admin/keys/applications/${app.id}`, { method: "DELETE" });
      await load();
    });
  };

  const keyFields = (value: KeyForm, setValue: (form: KeyForm) => void, idPrefix: string) => (
    <>
      <div className="field"><label htmlFor={`${idPrefix}-name`}>Key label</label>
        <input id={`${idPrefix}-name`} value={value.name} onChange={(e) => setValue({ ...value, name: e.target.value })} placeholder="Schemes production" minLength={2} maxLength={120} required /></div>
      <div className="field"><label htmlFor={`${idPrefix}-app`}>Application</label>
        <select id={`${idPrefix}-app`} value={value.applicationId} onChange={(e) => setValue({ ...value, applicationId: e.target.value })}>
          <option value="">No application</option>
          {applications.map((app) => <option key={app.id} value={app.id}>{app.name}</option>)}
        </select></div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field-help" style={{ fontWeight: 700, marginBottom: 8 }}>Endpoint permissions</legend>
        <div className="stack" style={{ gap: 9 }}>
          {PERMISSIONS.map((permission) => (
            <label key={permission} style={{ display: "flex", gap: 9, alignItems: "center", fontSize: 12 }}>
              <input type="checkbox" checked={value.permissions.includes(permission)}
                onChange={(e) => setValue({ ...value, permissions: e.target.checked ? [...value.permissions, permission] : value.permissions.filter((p) => p !== permission) })} />
              <code>{permission}</code>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="form-grid">
        <div className="field"><label htmlFor={`${idPrefix}-rpd`}>Requests per day</label>
          <input id={`${idPrefix}-rpd`} type="number" min={1} max={100000} value={value.requestsPerDay} onChange={(e) => setValue({ ...value, requestsPerDay: e.target.value })} required /></div>
        <div className="field"><label htmlFor={`${idPrefix}-tpm`}>Tokens per month</label>
          <input id={`${idPrefix}-tpm`} type="number" min={1} max={1000000000} value={value.tokensPerMonth} onChange={(e) => setValue({ ...value, tokensPerMonth: e.target.value })} required /></div>
        <div className="field"><label htmlFor={`${idPrefix}-rpm`}>Requests per minute (optional)</label>
          <input id={`${idPrefix}-rpm`} type="number" min={1} max={100000} value={value.requestsPerMinute} onChange={(e) => setValue({ ...value, requestsPerMinute: e.target.value })} placeholder="No limit" /></div>
        <div className="field"><label htmlFor={`${idPrefix}-expiry`}>Expiry (optional)</label>
          <input id={`${idPrefix}-expiry`} type="datetime-local" value={value.expiresAt} onChange={(e) => setValue({ ...value, expiresAt: e.target.value })} /></div>
      </div>
      <div className="field"><label htmlFor={`${idPrefix}-ips`}>IP allowlist (one IP or CIDR per line)</label>
        <textarea id={`${idPrefix}-ips`} style={{ minHeight: 56 }} value={value.ipAllowlist} onChange={(e) => setValue({ ...value, ipAllowlist: e.target.value })} placeholder={"203.0.113.10\n198.51.100.0/24"} />
        <span className="field-help">Empty allows any IP.</span></div>
      <div className="form-grid">
        <div className="field"><label htmlFor={`${idPrefix}-models`}>Allowed models (one per line)</label>
          <textarea id={`${idPrefix}-models`} style={{ minHeight: 56 }} value={value.allowedModels} onChange={(e) => setValue({ ...value, allowedModels: e.target.value })} placeholder={"gpt-4o\ngpt-4*"} />
          <span className="field-help">Empty allows any model. Trailing * is a prefix.</span></div>
        <div className="field"><label htmlFor={`${idPrefix}-providers`}>Allowed providers (one per line)</label>
          <textarea id={`${idPrefix}-providers`} style={{ minHeight: 56 }} value={value.allowedProviders} onChange={(e) => setValue({ ...value, allowedProviders: e.target.value })} placeholder="openai-compatible" />
          <span className="field-help">Empty allows any provider.</span></div>
      </div>
    </>
  );

  return <div className="content">
    <div className="page-heading">
      <div><div className="eyebrow">MACHINE IDENTITY</div><h1>API keys</h1>
        <p>Issue scoped IAN TECH keys for trusted applications, with rate limits, IP allowlists and model restrictions. Platform keys are separate from upstream AI provider credentials.</p></div>
      <span className="pill"><ShieldCheck size={13} /> Hash-only storage</span>
    </div>
    {message && <div className="alert alert-error" style={{ marginBottom: 14 }}>{message}</div>}
    {notice && <div className="alert alert-success" style={{ marginBottom: 14 }}>{notice}</div>}
    {secret && <div className="alert alert-success" style={{ marginBottom: 14 }}>
      <strong>Copy this key now — it is displayed only once.</strong>
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
        <code style={{ fontSize: 12, overflowWrap: "anywhere" }}>{secret}</code>
        <button className="btn btn-quiet" onClick={() => navigator.clipboard.writeText(secret)}><Copy size={14} /> Copy</button>
        <button className="btn btn-quiet" onClick={() => setSecret("")}>Dismiss</button>
      </div></div>}

    <div className="dashboard-grid">
      <section className="card card-pad">
        <div className="card-title"><div><h2>Issue a platform key</h2><p>Select only the permissions this client needs.</p></div><KeyRound size={17} /></div>
        <form className="stack" onSubmit={create}>
          {keyFields(form, setForm, "key")}
          <button className="btn btn-primary" disabled={busy || !form.name || form.permissions.length === 0}>
            <Plus size={14} />{busy ? "Working…" : "Create API key"}
          </button>
        </form>
      </section>

      <div className="stack">
        <section className="card card-pad">
          <div className="card-title"><div><h2>Applications</h2><p>Register external products such as Schemes, then issue per-app keys.</p></div></div>
          <form className="stack" onSubmit={createApplication}>
            <div className="field"><label htmlFor="app-name">Application name</label>
              <input id="app-name" value={appName} onChange={(e) => setAppName(e.target.value)} placeholder="Schemes" required /></div>
            <div className="field"><label htmlFor="app-desc">Description</label>
              <input id="app-desc" value={appDescription} onChange={(e) => setAppDescription(e.target.value)} placeholder="CBC schemes generator" /></div>
            <div className="field"><label htmlFor="app-home">Homepage URL</label>
              <input id="app-home" value={appHomepage} onChange={(e) => setAppHomepage(e.target.value)} placeholder="https://…" /></div>
            <button className="btn btn-quiet" disabled={busy || !appName}><Plus size={14} /> Register application</button>
          </form>
          {applications.length > 0 && <div style={{ marginTop: 14 }}>
            {applications.map((app) => (
              <div className="list-row" key={app.id}>
                <div className="row-main"><div>
                  <strong>{app.name}</strong>
                  <small><code>{app.slug}</code> · {Number(app.active_keys)} active keys · {Number(app.total_requests).toLocaleString()} requests · {Number(app.total_tokens).toLocaleString()} tokens</small>
                </div></div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <span className={`pill ${app.status === "active" ? "" : "pill-muted"}`}>{app.status}</span>
                  <button className="btn btn-quiet" disabled={busy} onClick={() => toggleApplication(app)}>{app.status === "active" ? "Disable" : "Enable"}</button>
                  <button className="btn btn-danger" disabled={busy} onClick={() => deleteApplication(app)}>Delete</button>
                </div>
              </div>
            ))}
          </div>}
        </section>
        <section className="card card-pad">
          <div className="card-title"><div><h2>Key safety</h2><p>Use the platform key only in trusted server-side applications.</p></div></div>
          <div className="alert">Never place an IAN TECH key in browser JavaScript, public repositories, or logs. If a key is exposed, rotate or revoke it immediately.</div>
          <p style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.6, marginTop: 14 }}>
            Daily/monthly quotas are reserved atomically before provider work. Per-minute limits, IP allowlists,
            model restrictions, deactivation and expiry are checked on every request. Deactivating pauses a key
            without losing it; revoking is permanent.
          </p>
        </section>
      </div>
    </div>

    {editing && <section className="card card-pad" style={{ marginTop: 16 }}>
      <div className="card-title"><div><h2>Edit key — {editing.name}</h2><p><code>{editing.key_prefix}…</code> · changes apply to the next request.</p></div>
        <button className="btn btn-quiet" onClick={() => setEditing(null)}>Cancel</button></div>
      <form className="stack" onSubmit={saveEdit}>
        {keyFields(editForm, setEditForm, "edit")}
        <button className="btn btn-primary" disabled={busy || editForm.permissions.length === 0}>Save changes</button>
      </form>
    </section>}

    {history && <section className="card" style={{ marginTop: 16 }}><div className="card-pad">
      <div className="card-title"><div><h2>Request history — {history.key.name}</h2>
        <p>{history.data.totals.requests.toLocaleString()} requests · {(history.data.totals.errorRate * 100).toFixed(1)}% errors · {history.data.totals.totalTokens.toLocaleString()} tokens · ${history.data.totals.estimatedCostUsd.toFixed(4)} estimated{history.data.totals.avgDurationMs != null ? ` · ${history.data.totals.avgDurationMs} ms avg` : ""}</p></div>
        <button className="btn btn-quiet" onClick={() => setHistory(null)}>Close</button></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Time</th><th>Endpoint</th><th>Provider / model</th><th>Tokens</th><th>Latency</th><th>Result</th></tr></thead>
        <tbody>{history.data.events.map((event) => (
          <tr key={event.request_id}>
            <td>{new Date(event.created_at).toLocaleString()}</td>
            <td><code>{event.endpoint}</code></td>
            <td>{event.provider || "—"}{event.model ? ` · ${event.model}` : ""}</td>
            <td>{(Number(event.prompt_tokens) + Number(event.completion_tokens)).toLocaleString()}</td>
            <td>{event.duration_ms == null ? "—" : `${event.duration_ms} ms`}</td>
            <td>{Number(event.success)
              ? <span className="pill">Success</span>
              : <span className="pill pill-warn">{event.error_code || "Failed"}</span>}</td>
          </tr>
        ))}</tbody>
      </table>{history.data.events.length === 0 && <div className="empty"><strong>No requests yet</strong><p>This key has not been used.</p></div>}</div>
    </div></section>}

    <section className="card" style={{ marginTop: 16 }}><div className="card-pad">
      <div className="card-title"><div><h2>Issued keys</h2><p>Only metadata and the key prefix are visible after creation.</p></div>
        <button className="btn btn-quiet" onClick={() => void load()}><RotateCcw size={14} /> Refresh</button></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Key</th><th>Application</th><th>Permissions</th><th>Limits</th><th>Policy</th><th>Expires</th><th>Last used</th><th>Status</th><th /></tr></thead>
        <tbody>{items.map((key) => {
          const expired = Boolean(key.expires_at && new Date(key.expires_at).getTime() <= Date.now());
          const inactive = Number(key.is_active ?? 1) === 0;
          const status = key.revoked_at ? "Revoked" : expired ? "Expired" : inactive ? "Deactivated" : "Active";
          const ips = asList(key.ip_allowlist);
          const models = asList(key.allowed_models);
          return <tr key={key.id}>
            <td><strong>{key.name}</strong><br /><code>{key.key_prefix}…</code>
              {key.rotated_at && <><br /><small>Rotated {new Date(key.rotated_at).toLocaleDateString()}</small></>}</td>
            <td>{key.application_name || "—"}</td>
            <td>{asList(key.permissions).join(", ")}</td>
            <td>{Number(key.requests_per_day).toLocaleString()}/day<br />{Number(key.tokens_per_month).toLocaleString()} tok/mo
              {key.requests_per_minute != null && <><br />{Number(key.requests_per_minute)}/min</>}</td>
            <td>{ips.length ? `${ips.length} IP rule${ips.length > 1 ? "s" : ""}` : "Any IP"}<br />
              {models.length ? models.join(", ") : "Any model"}</td>
            <td>{key.expires_at ? new Date(key.expires_at).toLocaleString() : "Never"}</td>
            <td>{key.last_used_at ? new Date(key.last_used_at).toLocaleString() : "Never"}</td>
            <td><span className={`pill ${status === "Active" ? "" : "pill-muted"}`}>{status}</span></td>
            <td>{!key.revoked_at && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button className="btn btn-quiet" disabled={busy} onClick={() => startEdit(key)}>Edit</button>
              <button className="btn btn-quiet" disabled={busy} onClick={() => rotate(key)}>Rotate</button>
              <button className="btn btn-quiet" disabled={busy} onClick={() => toggleActive(key)}>{inactive ? "Activate" : "Deactivate"}</button>
              <button className="btn btn-quiet" disabled={busy} onClick={() => showHistory(key)}>History</button>
              <button className="btn btn-danger" disabled={busy} onClick={() => revoke(key)}>Revoke</button>
            </div>}</td>
          </tr>;
        })}</tbody>
      </table>{items.length === 0 && <div className="empty"><KeyRound size={20} /><strong>No keys yet</strong><p>Create a scoped key to make authenticated API calls.</p></div>}</div>
    </div></section>
  </div>;
}
