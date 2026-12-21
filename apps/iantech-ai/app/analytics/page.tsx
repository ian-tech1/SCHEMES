"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- overview payload shape is server-defined */
import { useEffect, useState } from "react";
export default function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`/api/admin/overview?days=${days}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error?.message || `Request failed (${r.status})`);
      setData(j);
    }).catch((e) => setError(e.message));
  }, [days]);
  const rows = (title: string, items: Record<string, any>[] = []) => (
    <section className="card"><h2>{title}</h2>{items.length ? <table><thead><tr><th>Name</th><th>Requests</th><th>Failures</th><th>Tokens</th><th>Avg latency</th></tr></thead><tbody>{items.map((i, x) => <tr key={x}><td>{i.name || i.keyName || i.provider || i.endpoint || i.model || "—"}</td><td>{i.requests ?? i.totalRequests ?? 0}</td><td>{i.failures ?? i.failedRequests ?? 0}</td><td>{i.tokens ?? i.totalTokens ?? 0}</td><td>{i.avgLatencyMs ? `${Math.round(i.avgLatencyMs)} ms` : "—"}</td></tr>)}</tbody></table> : <p>No recorded usage in this period yet.</p>}</section>
  );
  return <main>
    <h1>Analytics</h1>
    <p>Real usage records from the database — requests, failures, tokens, latency and cost. Nothing here is demonstration data.</p>
    <label>Period <select value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7,14,30,90].map(d => <option key={d} value={d}>{d} days</option>)}</select></label>
    {" "}<a className="btn-secondary" href={`/api/admin/overview?days=${days}&format=csv`}>Download CSV</a>
    {error ? <p role="alert">{error}</p> : !data ? <p>Loading…</p> : <>
      <section className="card"><h2>Totals</h2><p>Requests: {data.totals?.requests ?? data.totalRequests ?? 0} · Failures: {data.totals?.failures ?? data.failedRequests ?? 0} · Tokens: {data.totals?.tokens ?? data.totalTokens ?? 0} · Estimated cost: ${Number(data.totals?.estimatedCostUsd ?? data.estimatedCostUsd ?? 0).toFixed(4)}</p></section>
      {rows("By API key", data.breakdowns?.byKey || data.byKey)}
      {rows("By provider", data.breakdowns?.byProvider || data.byProvider)}
      {rows("By endpoint", data.breakdowns?.byEndpoint || data.byEndpoint)}
      {rows("By model", data.breakdowns?.byModel || data.byModel || data.topModels)}
      {rows("By application", data.breakdowns?.byApplication || data.byApplication)}
    </>}
  </main>;
}
