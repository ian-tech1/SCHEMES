"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, Plus, RotateCcw, ShieldCheck } from "lucide-react";

type KeyRow = { id: string; key_prefix: string; name: string; permissions: string | string[]; requests_per_day: number; tokens_per_month: number; expires_at: string | null; revoked_at: string | null; last_used_at: string | null; created_at: string };
const permissions = ["chat:completions", "generate:documents", "models:read", "usage:read", "knowledge:search", "embeddings:create", "images:generate"];

export default function KeysPage() {
  const [items, setItems] = useState<KeyRow[]>([]);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>(["generate:documents", "models:read", "usage:read"]);
  const [requestsPerDay, setRequestsPerDay] = useState("1000");
  const [tokensPerMonth, setTokensPerMonth] = useState("1000000");
  const [expiresAt, setExpiresAt] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(() => fetch("/api/admin/keys", { cache: "no-store" }).then(async (response) => {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "Admin sign-in required.");
    setItems(data.data);
  }).catch((error) => setMessage(error.message)), []);
  useEffect(() => { void load(); }, [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/admin/keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, permissions: selected, requestsPerDay: Number(requestsPerDay), tokensPerMonth: Number(tokensPerMonth), ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Could not create key.");
      setSecret(data.data.secret); setName(""); setExpiresAt(""); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not create key."); }
    finally { setBusy(false); }
  }

  async function revoke(id: string) {
    if (!window.confirm("Revoke this key? Existing integrations using it will stop working immediately.")) return;
    const response = await fetch(`/api/admin/keys/${id}`, { method: "DELETE" }); const data = await response.json();
    if (!response.ok) { setMessage(data.error?.message || "Revocation failed."); return; }
    await load();
  }

  return <div className="content">
    <div className="page-heading"><div><div className="eyebrow">MACHINE IDENTITY</div><h1>API keys</h1><p>Issue scoped IAN TECH keys for trusted applications. Platform keys are separate from upstream AI provider credentials.</p></div><span className="pill"><ShieldCheck size={13} /> Hash-only storage</span></div>
    {message && <div className="alert alert-error" style={{ marginBottom: 14 }}>{message}</div>}
    {secret && <div className="alert alert-success" style={{ marginBottom: 14 }}><strong>Copy this key now — it is displayed only once.</strong><div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}><code style={{ fontSize: 12, overflowWrap: "anywhere" }}>{secret}</code><button className="btn btn-quiet" onClick={() => navigator.clipboard.writeText(secret)}><Copy size={14} /> Copy</button><button className="btn btn-quiet" onClick={() => setSecret("")}>Dismiss</button></div></div>}
    <div className="dashboard-grid">
      <section className="card card-pad"><div className="card-title"><div><h2>Issue a platform key</h2><p>Select only the permissions this client needs.</p></div><KeyRound size={17} /></div>
        <form className="stack" onSubmit={create}>
          <div className="field"><label htmlFor="key-name">Key label</label><input id="key-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Schemes production" minLength={2} maxLength={120} required /></div>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="field-help" style={{ fontWeight: 700, marginBottom: 8 }}>Endpoint permissions</legend><div className="stack" style={{ gap: 9 }}>{permissions.map((permission) => <label key={permission} style={{ display: "flex", gap: 9, alignItems: "center", fontSize: 12 }}><input type="checkbox" checked={selected.includes(permission)} onChange={(event) => setSelected((values) => event.target.checked ? [...values, permission] : values.filter((value) => value !== permission))} /><code>{permission}</code></label>)}</div></fieldset>
          <div className="form-grid"><div className="field"><label htmlFor="requests-day">Requests per day</label><input id="requests-day" type="number" min={1} max={100000} step={1} value={requestsPerDay} onChange={(event) => setRequestsPerDay(event.target.value)} required /></div><div className="field"><label htmlFor="tokens-month">Tokens per month</label><input id="tokens-month" type="number" min={1} max={1000000000} step={1} value={tokensPerMonth} onChange={(event) => setTokensPerMonth(event.target.value)} required /></div></div>
          <div className="field"><label htmlFor="key-expiry">Expiry (optional)</label><input id="key-expiry" type="datetime-local" min={new Date().toISOString().slice(0, 16)} value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /><span className="field-help">The key stops working at the selected time; leave blank for no expiry.</span></div>
          <button className="btn btn-primary" disabled={busy || !name || selected.length === 0}><Plus size={14} />{busy ? "Creating…" : "Create API key"}</button>
        </form>
      </section>
      <section className="card card-pad"><div className="card-title"><div><h2>Key safety</h2><p>Use the platform key only in trusted server-side applications.</p></div></div><div className="alert">Never place an IAN TECH key in browser JavaScript, public repositories, or logs. If a key is exposed, revoke it and issue a replacement.</div><p style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.6, marginTop: 14 }}>Daily request and monthly token limits are reserved atomically before provider work. Endpoint permissions and expiry are checked on every request.</p></section>
    </div>
    <section className="card" style={{ marginTop: 16 }}><div className="card-pad"><div className="card-title"><div><h2>Issued keys</h2><p>Only metadata and the key prefix are visible after creation.</p></div><button className="btn btn-quiet" onClick={load}><RotateCcw size={14} /> Refresh</button></div>
      <div className="table-wrap"><table><thead><tr><th>Key</th><th>Permissions</th><th>Daily limit</th><th>Monthly tokens</th><th>Expires</th><th>Last used</th><th>Status</th><th /></tr></thead><tbody>{items.map((key) => { const keyPermissions = Array.isArray(key.permissions) ? key.permissions : JSON.parse(key.permissions || "[]"); const expired = Boolean(key.expires_at && new Date(key.expires_at).getTime() <= Date.now()); return <tr key={key.id}><td><strong>{key.name}</strong><br /><code>{key.key_prefix}…</code></td><td>{keyPermissions.join(", ")}</td><td>{Number(key.requests_per_day).toLocaleString()}</td><td>{Number(key.tokens_per_month).toLocaleString()}</td><td>{key.expires_at ? new Date(key.expires_at).toLocaleString() : "Never"}</td><td>{key.last_used_at ? new Date(key.last_used_at).toLocaleString() : "Never"}</td><td><span className={`pill ${key.revoked_at || expired ? "pill-muted" : ""}`}>{key.revoked_at ? "Revoked" : expired ? "Expired" : "Active"}</span></td><td>{!key.revoked_at && <button className="btn btn-danger" onClick={() => revoke(key.id)}>Revoke</button>}</td></tr>; })}</tbody></table>{items.length === 0 && <div className="empty"><KeyRound size={20} /><strong>No keys yet</strong><p>Create a scoped key to make authenticated API calls.</p></div>}</div>
    </div></section>
  </div>;
}
