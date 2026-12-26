"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Copy, Heart, History, KeyRound, Play, Search, ShieldCheck } from "lucide-react";
import {
  buildCurl,
  buildEndpointUrl,
  isTryableInBrowser,
  junexCategories,
  junexEndpoints,
  junexStats,
  JUNEX_STATUS_LABEL,
  searchJunex,
  type JunexEndpoint,
  type JunexStatus,
} from "@/lib/junex-catalog";

const FAVOURITES_KEY = "itai-explorer-favourites";
const RECENT_KEY = "itai-explorer-recent";

function readStoredIds(key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

const statusStyle: Record<JunexStatus, React.CSSProperties> = {
  real: { background: "#e3f6d8", color: "#2e6b1e" },
  "provider-needed": { background: "#fff4dc", color: "#986026" },
  planned: { background: "#edf1ef", color: "#65756e" },
};

export default function ExplorerPage() {
  const stats = useMemo(() => junexStats(), []);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState<JunexStatus | "all">("all");
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [favourites, setFavourites] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string>(
    junexEndpoints.find((endpoint) => endpoint.id === "util-health")?.id || junexEndpoints[0].id,
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState("");
  const [tryState, setTryState] = useState<
    | { kind: "idle" }
    | { kind: "loading" }
    | { kind: "done"; status: number; ms: number; body: string }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  useEffect(() => {
    setFavourites(readStoredIds(FAVOURITES_KEY));
    setRecent(readStoredIds(RECENT_KEY));
  }, []);

  const selected = junexEndpoints.find((endpoint) => endpoint.id === selectedId) || junexEndpoints[0];

  const results = useMemo(() => {
    const found = searchJunex({ query, category, status });
    return favouritesOnly ? found.filter((endpoint) => favourites.includes(endpoint.id)) : found;
  }, [query, category, status, favouritesOnly, favourites]);

  function select(endpoint: JunexEndpoint) {
    setSelectedId(endpoint.id);
    setValues(Object.fromEntries((endpoint.params || []).map((param) => [param.name, param.example])));
    setTryState({ kind: "idle" });
    setRecent((previous) => {
      const next = [endpoint.id, ...previous.filter((id) => id !== endpoint.id)].slice(0, 8);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }

  function toggleFavourite(id: string) {
    setFavourites((previous) => {
      const next = previous.includes(id) ? previous.filter((fav) => fav !== id) : [...previous, id];
      try { localStorage.setItem(FAVOURITES_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }

  function copy(text: string, label: string) {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(label);
    window.setTimeout(() => setCopied(""), 1400);
  }

  async function tryEndpoint() {
    if (!isTryableInBrowser(selected)) return;
    setTryState({ kind: "loading" });
    const started = performance.now();
    try {
      const response = await fetch(buildEndpointUrl(selected, values), { cache: "no-store" });
      const text = await response.text();
      let body = text;
      try { body = JSON.stringify(JSON.parse(text), null, 2); } catch { /* keep raw text */ }
      setTryState({
        kind: "done",
        status: response.status,
        ms: Math.round(performance.now() - started),
        body: body.length > 6000 ? `${body.slice(0, 6000)}\n… (truncated)` : body,
      });
    } catch (error) {
      setTryState({ kind: "error", message: error instanceof Error ? error.message : "Request failed." });
    }
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const curl = buildCurl(selected, origin, values);
  const tryable = isTryableInBrowser(selected);
  const recentEndpoints = recent
    .map((id) => junexEndpoints.find((endpoint) => endpoint.id === id))
    .filter((endpoint): endpoint is JunexEndpoint => Boolean(endpoint));

  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">API EXPLORER</div>
          <h1>Every endpoint. <span className="serif">Honestly labelled.</span></h1>
          <p>
            Browse the IAN TECH AI API by category, favourite what you use, and try the live public
            endpoints right here. Anything not live yet says so — <strong>Provider needed</strong> and{" "}
            <strong>Planned</strong> routes return 404 today and are shown so you can see the roadmap,
            not to pretend they work.
          </p>
        </div>
        <Link href="/keys" className="btn btn-primary"><KeyRound size={14} /> Get an API key</Link>
      </div>

      <div className="stats-grid">
        <Stat value={String(stats.total)} label="Catalogued endpoints" note={`${stats.categories} categories`} />
        <Stat value={String(stats.real)} label="Live now" note={`${stats.publicReal} need no key`} />
        <Stat value={String(stats.providerNeeded)} label="Provider needed" note="Not live yet" />
        <Stat value={String(stats.planned)} label="Planned" note="On the roadmap" />
      </div>

      <section className="card card-pad" style={{ marginTop: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 13 }}>
          <div className="field">
            <label htmlFor="explorer-search"><Search size={12} /> Search endpoints</label>
            <input
              id="explorer-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="weather, sticker, hash, whatsapp…"
            />
          </div>
          <div className="field">
            <label htmlFor="explorer-status">Status</label>
            <select
              id="explorer-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as JunexStatus | "all")}
            >
              <option value="all">All statuses</option>
              <option value="real">Live</option>
              <option value="provider-needed">Provider needed</option>
              <option value="planned">Planned</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="explorer-favourites">Favourites</label>
            <button
              id="explorer-favourites"
              type="button"
              className={`btn ${favouritesOnly ? "btn-primary" : "btn-quiet"}`}
              aria-pressed={favouritesOnly}
              onClick={() => setFavouritesOnly((value) => !value)}
            >
              <Heart size={13} /> {favouritesOnly ? "Showing favourites" : `Favourites only (${favourites.length})`}
            </button>
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }} role="group" aria-label="Categories">
          <CategoryChip
            label={`All (${stats.total})`}
            active={category === "all"}
            onClick={() => setCategory("all")}
          />
          {junexCategories.map((item) => (
            <CategoryChip
              key={item.id}
              label={`${item.name} (${junexEndpoints.filter((endpoint) => endpoint.category === item.id).length})`}
              active={category === item.id}
              onClick={() => setCategory(item.id)}
            />
          ))}
        </div>

        {recentEndpoints.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div className="eyebrow"><History size={11} /> Recently viewed</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
              {recentEndpoints.map((endpoint) => (
                <button
                  key={endpoint.id}
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => select(endpoint)}
                >
                  {endpoint.method} {endpoint.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(min(420px,100%),1fr))",
          gap: 16,
          marginTop: 16,
          alignItems: "start",
        }}
      >
        <section className="card card-pad" aria-label="Endpoints">
          <div className="card-title">
            <div>
              <h2>{results.length} endpoint{results.length === 1 ? "" : "s"}</h2>
              <p>{category === "all" ? "All categories" : junexCategories.find((item) => item.id === category)?.blurb}</p>
            </div>
          </div>
          {results.length === 0 ? (
            <div className="empty">
              <strong>No endpoints match</strong>
              <p>Try a different search, category or status{favouritesOnly ? ", or add some favourites first" : ""}.</p>
            </div>
          ) : (
            results.map((endpoint) => (
              <div
                className="list-row"
                key={endpoint.id}
                style={endpoint.id === selected.id ? { background: "var(--teal-soft)", borderRadius: 10, paddingLeft: 8, paddingRight: 8 } : undefined}
              >
                <button
                  type="button"
                  onClick={() => select(endpoint)}
                  style={{ background: "none", border: 0, textAlign: "left", flex: 1, minWidth: 0, color: "inherit", padding: 0 }}
                  aria-current={endpoint.id === selected.id ? "true" : undefined}
                >
                  <span className="row-main">
                    <span className="pill">{endpoint.method}</span>
                    <span style={{ minWidth: 0 }}>
                      <strong>{endpoint.name}</strong>
                      <small style={{ wordBreak: "break-all" }}>{endpoint.path}</small>
                    </span>
                  </span>
                </button>
                <span className="pill" style={statusStyle[endpoint.status]}>{JUNEX_STATUS_LABEL[endpoint.status]}</span>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  aria-pressed={favourites.includes(endpoint.id)}
                  aria-label={`${favourites.includes(endpoint.id) ? "Remove" : "Add"} ${endpoint.name} ${favourites.includes(endpoint.id) ? "from" : "to"} favourites`}
                  onClick={() => toggleFavourite(endpoint.id)}
                >
                  <Heart size={13} fill={favourites.includes(endpoint.id) ? "currentColor" : "none"} />
                </button>
              </div>
            ))
          )}
        </section>

        <section className="card card-pad" aria-label="Endpoint detail and try panel" style={{ position: "sticky", top: 92 }}>
          <div className="card-title">
            <div>
              <h2>{selected.name}</h2>
              <p>{junexCategories.find((item) => item.id === selected.category)?.name} · {selected.description}</p>
            </div>
            <span className="pill" style={statusStyle[selected.status]}>{JUNEX_STATUS_LABEL[selected.status]}</span>
          </div>

          <p style={{ wordBreak: "break-all" }}>
            <span className="pill">{selected.method}</span>{" "}
            <strong>{buildEndpointUrl(selected, values)}</strong>
          </p>
          <p style={{ color: "var(--muted)", fontSize: 12 }}>
            Auth: {selected.auth === "public" ? "none (public)" : selected.auth === "api-key" ? `API key${selected.scope ? ` · scope ${selected.scope}` : ""}` : "signed-in session"}
          </p>
          {selected.note && <div className={selected.status === "real" ? "alert alert-success" : "alert"}>{selected.note}</div>}

          {(selected.params || []).length > 0 && (
            <div className="stack" style={{ marginTop: 14 }}>
              {(selected.params || []).map((param) => (
                <div className="field" key={param.name}>
                  <label htmlFor={`param-${param.name}`}>
                    {param.name}{param.required ? " *" : ""}{param.help ? ` — ${param.help}` : ""}
                  </label>
                  <input
                    id={`param-${param.name}`}
                    value={values[param.name] ?? param.example}
                    onChange={(event) => setValues((previous) => ({ ...previous, [param.name]: event.target.value }))}
                  />
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
            {tryable ? (
              <button type="button" className="btn btn-primary" onClick={tryEndpoint} disabled={tryState.kind === "loading"}>
                <Play size={13} /> {tryState.kind === "loading" ? "Trying…" : "Try it live"}
              </button>
            ) : (
              <span className="pill pill-warn">
                <ShieldCheck size={12} />
                {selected.status !== "real"
                  ? "Not live yet — cURL shows the proposed call"
                  : "Needs an API key — use cURL or the Playground"}
              </span>
            )}
            <button type="button" className="btn btn-quiet" onClick={() => copy(curl, "curl")}>
              <Copy size={13} /> {copied === "curl" ? "Copied" : "Copy cURL"}
            </button>
            <button
              type="button"
              className="btn btn-quiet"
              aria-pressed={favourites.includes(selected.id)}
              onClick={() => toggleFavourite(selected.id)}
            >
              <Heart size={13} fill={favourites.includes(selected.id) ? "currentColor" : "none"} />
              {favourites.includes(selected.id) ? "Favourited" : "Favourite"}
            </button>
            {selected.status === "real" && selected.auth === "api-key" && (
              <Link href="/playground" className="btn btn-quiet">Open Playground</Link>
            )}
          </div>

          <pre className="doc-output" style={{ marginTop: 14, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{curl}</pre>

          {tryState.kind === "done" && (
            <div style={{ marginTop: 14 }}>
              <div className={tryState.status < 400 ? "alert alert-success" : "alert alert-error"}>
                HTTP {tryState.status} · {tryState.ms} ms · live response from this server
              </div>
              <pre className="doc-output" style={{ marginTop: 10 }}>{tryState.body}</pre>
            </div>
          )}
          {tryState.kind === "error" && (
            <div className="alert alert-error" style={{ marginTop: 14 }}>Request failed: {tryState.message}</div>
          )}

          <p className="field-help" style={{ marginTop: 14 }}>
            Favourites and recent endpoints are stored only in this browser (localStorage).
            Utility-tool parameters travel in the URL — never paste secrets or real passwords into the Try panel.
          </p>
        </section>
      </div>
    </div>
  );
}

function Stat({ value, label, note }: { value: string; label: string; note: string }) {
  return (
    <section className="card stat-card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-note">{note}</div>
    </section>
  );
}

function CategoryChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`btn btn-sm ${active ? "btn-primary" : "btn-quiet"}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
    </button>
  );
}
