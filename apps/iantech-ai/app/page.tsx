"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, Bot, CircleDollarSign, KeyRound, Library, ShieldAlert, Sparkles, Users } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Stats = { totals: { requests: number; activeKeys: number; tokens: number; estimatedCostUsd: number; failures: number; users: number }; daily: { day: string; requests: number; tokens: number; cost: number }[]; providers: { provider: string; model: string; requests: number }[]; providerHealth: { id: number; provider: string; label: string; enabled: boolean; defaultModel: string }[]; knowledge: { collections: number; documents: number } };

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { fetch("/api/admin/overview", { cache: "no-store" }).then(async (r) => { const body = await r.json(); if (!r.ok) throw new Error(body.error?.message || "Administrator sign-in is needed."); setStats(body); }).catch((e) => setError(e.message)); }, []);
  return <div className="content">
    <div className="page-heading"><div><div className="eyebrow">SYSTEM OVERVIEW · V1.0</div><h1>Good systems make <span className="serif">good work.</span></h1><p>Monitor your independent AI service, providers, keys and document workflows from one place.</p></div><Link href="/playground" className="btn btn-primary"><Sparkles size={15} /> Open Playground</Link></div>
    {error && <section className="hero-band"><div><div className="eyebrow" style={{color:"#b7f078"}}>FIRST SETUP</div><h2>Claim your admin desk to configure AI.</h2><p>Sign in, complete the one-time administrator setup, then add an upstream provider key.</p></div><Link href="/setup" className="btn btn-accent">Set up administrator <ArrowUpRight size={14} /></Link></section>}
    {stats && <>
      <div className="stats-grid" style={{marginTop:16}}>
        <Stat icon={<Activity size={15}/>} label="API requests" value={stats.totals.requests.toLocaleString()} note={`${stats.totals.failures} failed requests`} />
        <Stat icon={<KeyRound size={15}/>} label="Active API keys" value={stats.totals.activeKeys.toLocaleString()} note="Scoped and revocable" />
        <Stat icon={<CircleDollarSign size={15}/>} label="Estimated spend" value={`$${stats.totals.estimatedCostUsd.toFixed(4)}`} note={`${stats.totals.tokens.toLocaleString()} tokens recorded`} />
        <Stat icon={<Users size={15}/>} label="Registered users" value={stats.totals.users.toLocaleString()} note="Manus-authenticated accounts" />
      </div>
      <div className="dashboard-grid">
        <section className="card card-pad"><div className="card-title"><div><h2>Usage activity</h2><p>Requests over the last 14 days · UTC</p></div><span className="pill">Live metrics</span></div><div className="chart-wrap">{stats.daily.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={stats.daily}><defs><linearGradient id="requestsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#29957b" stopOpacity={.25}/><stop offset="100%" stopColor="#29957b" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#edf1ee" vertical={false}/><XAxis dataKey="day" tick={{fontSize:10,fill:"#809087"}} tickFormatter={(v) => String(v).slice(5)} axisLine={false} tickLine={false}/><YAxis tick={{fontSize:10,fill:"#809087"}} axisLine={false} tickLine={false} allowDecimals={false}/><Tooltip contentStyle={{borderRadius:10,border:"1px solid #e1e9e4",fontSize:11}}/><Area type="monotone" dataKey="requests" stroke="#20806d" strokeWidth={2.5} fill="url(#requestsFill)"/></AreaChart></ResponsiveContainer> : <div className="empty"><Activity size={22}/><strong>No API activity yet</strong><p>Create a key and test your first request in the Playground.</p></div>}</div></section>
        <section className="card card-pad"><div className="card-title"><div><h2>Provider health</h2><p>Configured upstreams and defaults</p></div><Link href="/providers" className="pill">Manage</Link></div>{stats.providerHealth.length ? stats.providerHealth.map((provider) => <div className="list-row" key={provider.id}><div className="row-main"><span className="row-icon"><Bot size={15}/></span><div><strong>{provider.label}</strong><small>{provider.provider} · {provider.defaultModel}</small></div></div><span className={`pill ${provider.enabled ? "" : "pill-muted"}`}>{provider.enabled ? "Ready" : "Paused"}</span></div>) : <div className="empty"><Bot size={22}/><strong>No provider configured</strong><p>Add your upstream API key and model list to enable real generation.</p><Link href="/providers" className="btn btn-quiet">Configure provider</Link></div>}</section>
      </div>
      <div className="dashboard-grid">
        <section className="card card-pad"><div className="card-title"><div><h2>Popular models</h2><p>Most used models by request count</p></div></div>{stats.providers.length ? stats.providers.map((item, i) => <div className="list-row" key={`${item.provider}-${item.model}`}><div className="row-main"><span className="row-icon">{i+1}</span><div><strong>{item.model}</strong><small>{item.provider}</small></div></div><span className="mono">{Number(item.requests).toLocaleString()}</span></div>) : <div className="empty"><span className="row-icon"><Sparkles size={18}/></span><strong>Models appear after the first request</strong><p>Model identity and usage are tracked per provider.</p></div>}</section>
        <section className="card card-pad"><div className="card-title"><div><h2>Knowledge collections</h2><p>Private indexed source library</p></div><Link href="/knowledge" className="pill">Open</Link></div><div className="list-row"><div className="row-main"><span className="row-icon"><Library size={15}/></span><div><strong>{stats.knowledge.collections} collections</strong><small>{stats.knowledge.documents} documents indexed</small></div></div><ArrowUpRight size={14}/></div><div className="alert" style={{marginTop:12}}><ShieldAlert size={14} style={{verticalAlign:"middle",marginRight:6}}/>Educational output requires human review before classroom or official use.</div></section>
      </div>
    </>}
  </div>;
}

function Stat({icon,label,value,note}:{icon:React.ReactNode;label:string;value:string;note:string}) { return <section className="card stat-card"><div className="stat-label"><span>{label}</span>{icon}</div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></section>; }
