"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Copy, GitCompareArrows, KeyRound, Play, Send, Trash2 } from "lucide-react";

type ModelOption = { id: string; provider: string; provider_id: number; label: string; tasks?: string[]; pricing?: { inputPerMillion?: number; outputPerMillion?: number } };
type ChatTurn = { role: "user" | "assistant"; content: string; meta?: string };
type CompareResult = { text: string; meta: string; error?: string };

const ENDPOINTS = [
  { id: "chat", label: "POST /v1/chat/completions", method: "POST", path: "/api/v1/chat/completions", body: '{\n  "messages": [{ "role": "user", "content": "Reply with a helpful answer." }],\n  "temperature": 0.2,\n  "max_tokens": 1000\n}' },
  { id: "responses", label: "POST /v1/responses", method: "POST", path: "/api/v1/responses", body: '{\n  "input": "Explain photosynthesis in two sentences.",\n  "max_output_tokens": 500\n}' },
  { id: "generate", label: "POST /v1/generate", method: "POST", path: "/api/v1/generate", body: '{\n  "type": "lesson-plan",\n  "subject": "Science",\n  "grade": "Grade 6",\n  "term": "Term 1",\n  "instructions": "Include inclusive activities and a quick formative check."\n}' },
  { id: "embeddings", label: "POST /v1/embeddings", method: "POST", path: "/api/v1/embeddings", body: '{\n  "input": "Mukuyu Junior School"\n}' },
  { id: "images", label: "POST /v1/images/generations", method: "POST", path: "/api/v1/images/generations", body: '{\n  "prompt": "A Kenyan primary school science poster, bright and simple",\n  "size": "1024x1024"\n}' },
  { id: "knowledge", label: "POST /v1/knowledge/search", method: "POST", path: "/api/v1/knowledge/search", body: '{\n  "query": "photosynthesis",\n  "collection_ids": []\n}' },
  { id: "models", label: "GET /v1/models", method: "GET", path: "/api/v1/models", body: "" },
  { id: "usage", label: "GET /v1/usage", method: "GET", path: "/api/v1/usage", body: "" },
  { id: "documents", label: "GET /v1/documents", method: "GET", path: "/api/v1/documents", body: "" },
  { id: "conversations", label: "GET /v1/conversations", method: "GET", path: "/api/v1/conversations", body: "" },
  { id: "health", label: "GET /v1/health", method: "GET", path: "/api/v1/health", body: "" },
] as const;

export default function PlaygroundPage() {
  const [apiKey, setApiKey] = useState("");
  const [tab, setTab] = useState<"chat" | "compare" | "endpoint">("chat");
  const [models, setModels] = useState<ModelOption[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  // Chat state
  const [modelKey, setModelKey] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("You are a helpful assistant for Kenyan CBC teachers.");
  const [temperature, setTemperature] = useState("0.7");
  const [topP, setTopP] = useState("0.95");
  const [maxTokens, setMaxTokens] = useState("1000");
  const [stop, setStop] = useState("");
  const [seed, setSeed] = useState("");
  const [responseFormat, setResponseFormat] = useState("text");
  const [streaming, setStreaming] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Compare state
  const [comparePrompt, setComparePrompt] = useState("Write a one-paragraph introduction to fractions for Grade 5.");
  const [compareA, setCompareA] = useState("");
  const [compareB, setCompareB] = useState("");
  const [compareResults, setCompareResults] = useState<{ a?: CompareResult; b?: CompareResult }>({});

  // Endpoint tester state
  const [endpointId, setEndpointId] = useState<string>("chat");
  const [requestBody, setRequestBody] = useState<string>(ENDPOINTS[0].body);
  const [output, setOutput] = useState("");

  useEffect(() => setApiKey(sessionStorage.getItem("itai-playground-key") || ""), []);

  function saveKey(value: string) {
    setApiKey(value);
    if (value) sessionStorage.setItem("itai-playground-key", value);
    else sessionStorage.removeItem("itai-playground-key");
  }

  const selectedModel = models.find((model) => `${model.provider_id}:${model.id}` === modelKey);

  const loadModels = useCallback(async () => {
    if (!apiKey) { setMessage("Enter a platform API key to load the model picker."); return; }
    try {
      const response = await fetch("/api/v1/models", { headers: { authorization: `Bearer ${apiKey}` } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || `HTTP ${response.status}`);
      const chatModels = (data.data as ModelOption[]).filter((model) => !model.tasks || model.tasks.includes("chat"));
      setModels(chatModels);
      if (chatModels.length) {
        setModelKey((current) => current || `${chatModels[0].provider_id}:${chatModels[0].id}`);
        setCompareA((current) => current || `${chatModels[0].provider_id}:${chatModels[0].id}`);
        setCompareB((current) => current || `${(chatModels[1] || chatModels[0]).provider_id}:${(chatModels[1] || chatModels[0]).id}`);
      }
      setMessage(chatModels.length ? `${chatModels.length} chat models available.` : "No chat models are configured yet. Add a provider first.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load models.");
    }
  }, [apiKey]);

  useEffect(() => { if (apiKey) void loadModels(); }, [apiKey, loadModels]);

  function chatPayload(extra: Record<string, unknown> = {}) {
    return {
      ...(selectedModel ? { model: selectedModel.id, provider_id: selectedModel.provider_id } : {}),
      temperature: Number(temperature),
      top_p: Number(topP),
      max_tokens: Number(maxTokens),
      ...(stop.trim() ? { stop: stop.split(",").map((value) => value.trim()).filter(Boolean) } : {}),
      ...(seed.trim() ? { seed: Number(seed) } : {}),
      ...(responseFormat !== "text" ? { response_format: { type: responseFormat } } : {}),
      ...extra,
    };
  }

  async function runChat() {
    const content = prompt.trim();
    if (!content || busy) return;
    setBusy(true); setMessage("");
    setPrompt("");
    const nextTurns: ChatTurn[] = [...turns, { role: "user", content }];
    setTurns([...nextTurns, { role: "assistant", content: "" }]);
    const started = Date.now();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const messages = [
        ...(conversationId || !systemPrompt.trim() ? [] : [{ role: "system", content: systemPrompt }]),
        { role: "user", content },
      ];
      const response = await fetch("/api/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(chatPayload({ messages, stream: streaming, ...(conversationId ? { conversation_id: conversationId } : {}) })),
        signal: controller.signal,
      });
      const latency = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error?.message || `HTTP ${response.status}`);
      }
      const returnedConversation = response.headers.get("x-conversation-id");
      if (returnedConversation) setConversationId(returnedConversation);
      if (streaming && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let partial = "";
        let answer = "";
        let usageMeta = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          partial += decoder.decode(value, { stream: true });
          const lines = partial.split("\n");
          partial = lines.pop() || "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            try {
              const chunk = JSON.parse(data);
              answer += chunk.choices?.[0]?.delta?.content || "";
              if (chunk.usage) usageMeta = `${chunk.usage.prompt_tokens} in / ${chunk.usage.completion_tokens} out tokens`;
              if (chunk.error) throw new Error(chunk.error.message);
            } catch (error) {
              if (error instanceof Error && error.message && !error.message.startsWith("Unexpected")) throw error;
            }
          }
          setTurns([...nextTurns, { role: "assistant", content: answer }]);
        }
        setTurns([...nextTurns, { role: "assistant", content: answer, meta: `${selectedModel?.label || ""} ${selectedModel?.id || ""} · ${usageMeta} · ${latency()} · request ${response.headers.get("x-request-id") || "n/a"}` }]);
      } else {
        const data = await response.json();
        if (data.conversation_id) setConversationId(data.conversation_id);
        const answer = data.choices?.[0]?.message?.content || "";
        const usage = data.usage || {};
        setTurns([...nextTurns, {
          role: "assistant",
          content: answer,
          meta: `${data.provider || ""} ${data.model || ""} · ${usage.prompt_tokens ?? 0} in / ${usage.completion_tokens ?? 0} out tokens · est. $${Number(usage.estimated_cost_usd || 0).toFixed(6)} · ${latency()} · request ${response.headers.get("x-request-id") || "n/a"}`,
        }]);
      }
    } catch (error) {
      setTurns(nextTurns);
      setMessage(error instanceof Error ? error.message : "Chat request failed.");
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  async function runOneCompare(key: string): Promise<CompareResult> {
    const model = models.find((entry) => `${entry.provider_id}:${entry.id}` === key);
    const started = Date.now();
    try {
      const response = await fetch("/api/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          ...(model ? { model: model.id, provider_id: model.provider_id } : {}),
          messages: [{ role: "user", content: comparePrompt }],
          temperature: Number(temperature),
          max_tokens: Number(maxTokens),
          stream: false,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message || `HTTP ${response.status}`);
      const usage = data.usage || {};
      return {
        text: data.choices?.[0]?.message?.content || "",
        meta: `${data.provider} ${data.model} · ${usage.prompt_tokens ?? 0}/${usage.completion_tokens ?? 0} tokens · est. $${Number(usage.estimated_cost_usd || 0).toFixed(6)} · ${((Date.now() - started) / 1000).toFixed(1)}s`,
      };
    } catch (error) {
      return { text: "", meta: `${((Date.now() - started) / 1000).toFixed(1)}s`, error: error instanceof Error ? error.message : "Request failed." };
    }
  }

  async function runCompare() {
    if (busy) return;
    setBusy(true); setMessage(""); setCompareResults({});
    const [a, b] = await Promise.all([runOneCompare(compareA), runOneCompare(compareB)]);
    setCompareResults({ a, b });
    setBusy(false);
  }

  async function runEndpoint() {
    const endpoint = ENDPOINTS.find((entry) => entry.id === endpointId) || ENDPOINTS[0];
    setBusy(true); setMessage(""); setOutput("");
    try {
      const response = await fetch(endpoint.path, {
        method: endpoint.method,
        headers: {
          ...(endpoint.method === "POST" ? { "content-type": "application/json" } : {}),
          ...(endpoint.id === "health" ? {} : { authorization: `Bearer ${apiKey}` }),
        },
        body: endpoint.method === "POST" ? JSON.stringify(JSON.parse(requestBody)) : undefined,
      });
      const text = await response.text();
      setMessage(`HTTP ${response.status} · request ${response.headers.get("x-request-id") || "n/a"}${response.headers.get("x-itai-ignored-params") ? ` · ignored: ${response.headers.get("x-itai-ignored-params")}` : ""}`);
      try { setOutput(JSON.stringify(JSON.parse(text), null, 2)); } catch { setOutput(text); }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed.");
    } finally { setBusy(false); }
  }

  const modelSelect = (value: string, onChange: (value: string) => void, label: string) => (
    <div className="field"><label>{label}</label>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Platform default (routing)</option>
        {models.map((model) => <option key={`${model.provider_id}:${model.id}`} value={`${model.provider_id}:${model.id}`}>{model.label} · {model.id}</option>)}
      </select>
    </div>
  );

  return <div className="content">
    <div className="page-heading"><div><div className="eyebrow">TEST BEFORE INTEGRATION</div><h1>API Playground</h1><p>Chat with streaming, compare two models, or call any endpoint directly. Your platform key stays in this tab&apos;s session storage only.</p></div><span className="pill"><Activity size={13} /> Live API</span></div>
    <div className="alert" style={{ marginBottom: 14 }}>Use a low-limit test key. Never paste an upstream provider key here; clear this tab when finished.</div>
    {message && <div className="alert" style={{ marginBottom: 14 }}>{message}</div>}

    <section className="card card-pad" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
        <div className="field" style={{ flex: "1 1 320px" }}><label>IAN TECH platform API key</label>
          <input type="password" autoComplete="off" value={apiKey} onChange={(event) => saveKey(event.target.value)} placeholder="ITAI_…" />
          <span className="field-help">sessionStorage only — cleared when the tab closes.</span>
        </div>
        <button className="btn btn-quiet" onClick={loadModels} disabled={!apiKey}>Load models</button>
        <button className="btn btn-quiet" onClick={() => { saveKey(""); setModels([]); setMessage("Playground key cleared from this tab."); }}><Trash2 size={14} /> Clear key</button>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
        <button className={`btn ${tab === "chat" ? "btn-primary" : "btn-quiet"}`} onClick={() => setTab("chat")}><Send size={14} /> Chat</button>
        <button className={`btn ${tab === "compare" ? "btn-primary" : "btn-quiet"}`} onClick={() => setTab("compare")}><GitCompareArrows size={14} /> Compare models</button>
        <button className={`btn ${tab === "endpoint" ? "btn-primary" : "btn-quiet"}`} onClick={() => setTab("endpoint")}><Play size={14} /> Endpoint tester</button>
      </div>
    </section>

    {tab === "chat" && <div className="dashboard-grid">
      <section className="card card-pad"><div className="card-title"><div><h2>Chat setup</h2><p>Provider/model picker and sampling parameters.</p></div></div><div className="stack">
        {modelSelect(modelKey, setModelKey, "Provider / model")}
        <div className="field"><label>System prompt (first turn)</label><textarea value={systemPrompt} onChange={(event) => setSystemPrompt(event.target.value)} rows={3} /></div>
        <div className="form-grid">
          <div className="field"><label>Temperature ({temperature})</label><input type="range" min={0} max={2} step={0.05} value={temperature} onChange={(event) => setTemperature(event.target.value)} /></div>
          <div className="field"><label>Top P ({topP})</label><input type="range" min={0} max={1} step={0.05} value={topP} onChange={(event) => setTopP(event.target.value)} /></div>
          <div className="field"><label>Max tokens</label><input type="number" min={1} max={32768} value={maxTokens} onChange={(event) => setMaxTokens(event.target.value)} /></div>
          <div className="field"><label>Response format</label>
            <select value={responseFormat} onChange={(event) => setResponseFormat(event.target.value)}>
              <option value="text">text</option><option value="json_object">json_object</option>
            </select>
          </div>
          <div className="field"><label>Stop sequences (comma separated)</label><input value={stop} onChange={(event) => setStop(event.target.value)} placeholder="Optional — leave blank for none" /></div>
          <div className="field"><label>Seed (optional)</label><input type="number" value={seed} onChange={(event) => setSeed(event.target.value)} placeholder="Optional — leave blank for random" /></div>
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={streaming} onChange={(event) => setStreaming(event.target.checked)} /> Stream response</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn-quiet" onClick={() => { setTurns([]); setConversationId(null); }}>New conversation</button>
          {busy && <button className="btn btn-danger" onClick={() => abortRef.current?.abort()}>Stop</button>}
        </div>
        {conversationId && <span className="field-help">Continuing conversation {conversationId.slice(0, 8)}… — follow-ups keep context server-side.</span>}
      </div></section>
      <section className="card card-pad"><div className="card-title"><div><h2>Conversation</h2><p>Tokens and estimated cost shown per reply.</p></div></div>
        <div className="stack chat-scroll" style={{ maxHeight: 520, overflowY: "auto", marginBottom: 12, paddingTop: 4 }}>
          {turns.length ? turns.map((turn, index) => <div key={index} className={`chat-bubble chat-bubble-${turn.role}`} style={{ whiteSpace: "pre-wrap" }}>
            <strong>{turn.role === "user" ? "You" : "Assistant"}</strong>
            <div>{turn.content || (busy ? "…" : "")}</div>
            {turn.meta && <small>{turn.meta}</small>}
          </div>) : <div className="empty"><KeyRound size={21} /><strong>Ready</strong><p>Load models with your key, then send a message. A provider must be configured first.</p></div>}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="chat-input" style={{ flex: 1, minWidth: 0 }} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ask something…" onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void runChat(); } }} />
          <button className="btn btn-primary" onClick={runChat} disabled={busy || !apiKey || !prompt.trim()}><Send size={14} /> Send</button>
        </div>
      </section>
    </div>}

    {tab === "compare" && <section className="card card-pad">
      <div className="card-title"><div><h2>Compare two models</h2><p>Same prompt, side by side, with tokens, cost and latency.</p></div></div>
      <div className="stack">
        <div className="form-grid">
          {modelSelect(compareA, setCompareA, "Model A")}
          {modelSelect(compareB, setCompareB, "Model B")}
        </div>
        <div className="field"><label>Prompt</label><textarea value={comparePrompt} onChange={(event) => setComparePrompt(event.target.value)} rows={3} /></div>
        <button className="btn btn-primary" onClick={runCompare} disabled={busy || !apiKey || !comparePrompt.trim()} style={{ alignSelf: "flex-start" }}>{busy ? "Running both…" : "Run comparison"}</button>
        <div className="dashboard-grid">
          {(["a", "b"] as const).map((side) => <div key={side} className="card card-pad">
            <h3>Model {side.toUpperCase()}</h3>
            {compareResults[side] ? <>
              {compareResults[side]!.error ? <div className="alert alert-error">{compareResults[side]!.error}</div> : <div style={{ whiteSpace: "pre-wrap" }}>{compareResults[side]!.text}</div>}
              <small>{compareResults[side]!.meta}</small>
            </> : <p className="field-help">No result yet.</p>}
          </div>)}
        </div>
      </div>
    </section>}

    {tab === "endpoint" && <div className="dashboard-grid">
      <section className="card card-pad"><div className="card-title"><div><h2>Endpoint tester</h2><p>Raw request against the versioned API.</p></div><Play size={16} /></div><div className="stack">
        <div className="field"><label>Endpoint</label>
          <select value={endpointId} onChange={(event) => {
            setEndpointId(event.target.value);
            const endpoint = ENDPOINTS.find((entry) => entry.id === event.target.value);
            if (endpoint) setRequestBody(endpoint.body);
          }}>
            {ENDPOINTS.map((endpoint) => <option key={endpoint.id} value={endpoint.id}>{endpoint.label}</option>)}
          </select>
        </div>
        <div className="field"><label>JSON request body</label>
          <textarea style={{ minHeight: 240, fontFamily: "var(--font-mono, monospace)" }} value={requestBody} onChange={(event) => setRequestBody(event.target.value)} spellCheck={false} disabled={ENDPOINTS.find((entry) => entry.id === endpointId)?.method === "GET"} />
        </div>
        <button className="btn btn-primary" onClick={runEndpoint} disabled={busy || (!apiKey && endpointId !== "health")} style={{ alignSelf: "flex-start" }}>{busy ? "Calling API…" : <><Play size={14} /> Send request</>}</button>
      </div></section>
      <section className="card card-pad"><div className="card-title"><div><h2>Response</h2><p>Status, request ID and body.</p></div>
        <button className="btn btn-quiet" onClick={() => navigator.clipboard.writeText(output)} disabled={!output}><Copy size={13} /> Copy</button></div>
        {output ? <pre className="doc-output">{output}</pre> : <div className="empty"><KeyRound size={21} /><strong>Ready for a request</strong><p>Pick an endpoint and send. Embeddings/images need a model configured for that task.</p></div>}
      </section>
    </div>}
  </div>;
}
