"use client";

import { useEffect, useState } from "react";
import { Activity, Copy, KeyRound, Play, Trash2 } from "lucide-react";

const defaultGenerateRequest = `{
  "type": "lesson-plan",
  "subject": "Science",
  "grade": "Grade 6",
  "term": "Term 1",
  "instructions": "Include inclusive activities and a quick formative check."
}`;

const defaultChatRequest = `{
  "messages": [{
    "role": "user",
    "content": "Reply with a helpful answer."
  }],
  "temperature": 0.2,
  "max_tokens": 4000
}`;

export default function PlaygroundPage() {
  const [apiKey, setApiKey] = useState("");
  const [mode, setMode] = useState("generate");
  const [request, setRequest] = useState(defaultGenerateRequest);
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => setApiKey(sessionStorage.getItem("itai-playground-key") || ""), []);

  function saveKey(value: string) {
    setApiKey(value);
    sessionStorage.setItem("itai-playground-key", value);
  }

  async function run() {
    setBusy(true);
    setMessage("");
    setOutput("");
    try {
      const data = JSON.parse(request);
      if (mode === "models" || mode === "usage" || mode === "health") {
        const response = await fetch(`/api/v1/${mode}`, { headers: mode === "health" ? {} : { authorization: `Bearer ${apiKey}` } });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
        setOutput(JSON.stringify(body, null, 2));
        setMessage(`HTTP ${response.status} · request ${response.headers.get("x-request-id") || "n/a"}`);
        return;
      }
      const { prompt, ...rest } = data;
      const payload = mode === "chat" ? (rest.messages ? rest : { ...rest, messages: [{ role: "user", content: prompt || "Create a concise lesson-plan outline." }] }) : data;
      const response = await fetch(mode === "chat" ? "/api/v1/chat/completions" : "/api/v1/generate", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(payload),
      });
      const text = await response.text();
      setMessage(`HTTP ${response.status} · request ${response.headers.get("x-request-id") || "n/a"}`);
      if (!response.ok) { let detail = text; try { detail = JSON.parse(text).error?.message || text; } catch { /* keep raw */ } throw new Error(detail || `HTTP ${response.status}`); }
      try { setOutput(JSON.stringify(JSON.parse(text), null, 2)); } catch { setOutput(text); }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  function changeMode(value: string) {
    setMode(value);
    if (value === "chat" && request === defaultGenerateRequest) setRequest(defaultChatRequest);
    if (value === "generate" && request === defaultChatRequest) setRequest(defaultGenerateRequest);
  }

  return <div className="content">
    <div className="page-heading"><div><div className="eyebrow">TEST BEFORE INTEGRATION</div><h1>API Playground</h1><p>Explore versioned endpoints using a platform key. The key is stored in this browser tab&apos;s session storage only.</p></div><span className="pill"><Activity size={13} /> Live API</span></div>
    <div className="alert" style={{ marginBottom: 14 }}>Use a low-limit test key. Never paste an upstream provider key here; clear this tab when finished.</div>
    <div className="dashboard-grid">
      <section className="card card-pad"><div className="card-title"><div><h2>Request setup</h2><p>Choose an endpoint and provide the request payload.</p></div><Play size={16} /></div><div className="stack">
        <div className="field"><label>IAN TECH platform API key</label><input type="password" autoComplete="off" value={apiKey} onChange={event => saveKey(event.target.value)} placeholder="ITAI_…" /><span className="field-help">Stored in sessionStorage; it clears when the tab closes.</span></div>
        <div className="field"><label>Endpoint</label><select value={mode} onChange={event => changeMode(event.target.value)}><option value="generate">POST /api/v1/generate</option><option value="chat">POST /api/v1/chat/completions</option><option value="models">GET /api/v1/models</option><option value="usage">GET /api/v1/usage</option><option value="health">GET /api/v1/health</option></select></div>
        <div className="field"><label>JSON request body</label><textarea style={{ minHeight: 260, fontFamily: "var(--font-mono, monospace)" }} value={request} onChange={event => setRequest(event.target.value)} spellCheck={false} /><span className="field-help">Chat requests default to <strong>max_tokens: 4,000</strong>; you can increase it up to 8,192 if your key quota permits.</span></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button className="btn btn-primary" onClick={run} disabled={busy || (!apiKey && mode !== "health")}>{busy ? "Calling API…" : <><Play size={14} /> Send request</>}</button><button className="btn btn-quiet" onClick={() => { saveKey(""); setMessage("Playground key cleared from this tab."); }}><Trash2 size={14} /> Clear key</button></div>
      </div></section>
      <section className="card card-pad"><div className="card-title"><div><h2>Response</h2><p>Provider output and request details.</p></div><button className="btn btn-quiet" onClick={() => navigator.clipboard.writeText(output)} disabled={!output}><Copy size={13} /> Copy</button></div>{message && <div className="alert alert-error" style={{ marginBottom: 12 }}>{message}</div>}{output ? <pre className="doc-output">{output}</pre> : <div className="empty"><KeyRound size={21} /><strong>Ready for a request</strong><p>Enter a scoped platform key and send a sample request. A provider must be configured first.</p></div>}</section>
    </div>
  </div>;
}
