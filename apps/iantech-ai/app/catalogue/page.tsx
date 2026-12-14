"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Copy, KeyRound, Play, ShieldCheck, Sparkles } from "lucide-react";

type Category = { id: string; name: string; blurb: string };
type Endpoint = { category: string; method: "GET" | "POST"; path: string; description: string; scope: string; params?: { name: string; required: boolean; example: string }[] };

type Catalogue = { categories: Category[]; endpoints: Endpoint[] };

export default function CataloguePage() {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [category, setCategory] = useState("generation");
  const [copied, setCopied] = useState("");
  useEffect(() => { fetch("/api/catalogue").then((r) => r.json()).then(setCatalogue).catch(() => setCatalogue({ categories: [], endpoints: [] })); }, []);
  const selected = useMemo(() => catalogue?.categories.find((item) => item.id === category) || catalogue?.categories[0], [catalogue, category]);
  const endpoints = catalogue?.endpoints.filter((item) => item.category === selected?.id) || [];
  function copy(text: string) { navigator.clipboard?.writeText(text); setCopied(text); window.setTimeout(() => setCopied(""), 1400); }
  return <div className="content">
    <div className="page-heading"><div><div className="eyebrow">DEVELOPER API HUB · V1</div><h1>One control plane. <span className="serif">Every workflow.</span></h1><p>Discover IAN TECH AI capabilities, test scoped endpoints, and connect your applications without exposing provider credentials.</p></div><Link href="/playground" className="btn btn-primary"><Play size={14}/> Open tester</Link></div>
    <section className="hero-band"><div><div className="eyebrow" style={{ color: "#b7f078" }}>SERVER-SIDE READY</div><h2>Build once, connect Schemes, MovieBox and future apps.</h2><p>Platform keys are scoped, revocable, quota-controlled and accepted with Bearer authorization or x-api-key.</p></div><Link href="/keys" className="btn btn-accent"><KeyRound size={14}/> Manage keys <ArrowUpRight size={14}/></Link></section>
    <div className="stats-grid" style={{ marginTop: 16 }}><Stat value={String(catalogue?.endpoints.length || 0)} label="API endpoints" /><Stat value={String(catalogue?.categories.length || 0)} label="Capability groups" /><Stat value="2" label="Auth header styles" /><Stat value="24/7" label="Health monitoring" /></div>
    <section className="card card-pad" style={{ marginTop: 16 }}><div className="card-title"><div><h2>Browse capability groups</h2><p>IAN TECH AI equivalents to a public API marketplace catalogue.</p></div><span className="pill"><Sparkles size={13}/> Live catalogue</span></div><div className="dashboard-grid" style={{ marginTop: 12 }}>{(catalogue?.categories || []).map((item) => <button type="button" className={`card card-pad ${item.id === selected?.id ? "catalogue-selected" : ""}`} key={item.id} onClick={() => setCategory(item.id)} style={{ textAlign: "left", cursor: "pointer" }}><div className="eyebrow">{(catalogue?.endpoints.filter((endpoint) => endpoint.category === item.id).length || 0)} endpoints</div><h3 style={{ margin: "8px 0 6px" }}>{item.name}</h3><p style={{ margin: 0, color: "var(--muted)" }}>{item.blurb}</p></button>)}</div></section>
    <section className="card card-pad" style={{ marginTop: 16 }}><div className="card-title"><div><h2>{selected?.name || "Endpoints"}</h2><p>{selected?.blurb || "Loading catalogue…"}</p></div></div>{endpoints.map((endpoint) => <div className="list-row" key={`${endpoint.method}-${endpoint.path}`}><div className="row-main"><span className="pill">{endpoint.method}</span><div><strong className="mono">{endpoint.path}</strong><small>{endpoint.description} · scope: {endpoint.scope}</small></div></div><button type="button" className="btn btn-quiet" onClick={() => copy(`curl -X ${endpoint.method} https://iantech-ai.vercel.app${endpoint.path} -H "Authorization: Bearer $IANTECH_AI_API_KEY"`)}><Copy size={13}/>{copied.includes(endpoint.path) ? "Copied" : "Copy"}</button></div>)}</section>
    <section className="dashboard-grid" style={{ marginTop: 16 }}><div className="card card-pad"><div className="card-title"><div><h2>Safe integration model</h2><p>Keep all platform keys on your server.</p></div><ShieldCheck size={18}/></div><ol style={{ color: "var(--muted)", lineHeight: 1.9, paddingLeft: 20 }}><li>Generate a least-privilege key under <Link href="/keys">API keys</Link>.</li><li>Store it as a server-only environment variable.</li><li>Call IAN TECH AI from MovieBox, Schemes or another backend.</li><li>Return only the required result to your browser or mobile app.</li></ol></div><div className="card card-pad"><div className="card-title"><div><h2>Licensed data connectors</h2><p>Extend the platform responsibly.</p></div></div><div className="alert">Movie, sports, music, news and live-stream catalogues require licensed or authorized upstream providers. The hub provides the integration surface; it does not copy or proxy unauthorized streams or downloads.</div><Link href="/providers" className="btn btn-quiet" style={{ marginTop: 12 }}>Configure provider <ArrowUpRight size={14}/></Link></div></section>
  </div>;
}

function Stat({ value, label }: { value: string; label: string }) { return <section className="card stat-card"><div className="stat-value">{value}</div><div className="stat-note">{label}</div></section>; }
