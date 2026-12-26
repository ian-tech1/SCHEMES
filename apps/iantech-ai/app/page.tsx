"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity, ArrowUpRight, Bot, CircleDollarSign, Compass, Download, Gauge,
  HeartPulse, KeyRound, Library, MessagesSquare, Settings, ShieldAlert,
  Sparkles, Users,
} from "lucide-react";
import { JUNEX_PLANS, formatDailyLimit, formatJunexPrice } from "@/lib/junex-plans";
import {
  Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

type Breakdown = {
  label: string; requests: number; failures: number; errorRate: number;
  tokens: number; costUsd: number; avgDurationMs: number | null;
};
type Stats = {
  totals: {
    requests: number; activeKeys: number; tokens: number; estimatedCostUsd: number;
    failures: number; errorRate: number; users: number; applications: number;
    avgDurationMs: number | null; p95DurationMs: number | null; schemaReady: boolean;
  };
  daily: { day: string; requests: number; tokens: number; cost: number; failures: number; avgDurationMs: number | null }[];
  providers: { provider: string; model: string; requests: number }[];
  analytics: {
    days: number; byKey: Breakdown[]; byProvider: Breakdown[]; byEndpoint: Breakdown[];
    byModel: Breakdown[]; byApplication: Breakdown[];
  };
  providerHealth: { id: number; provider: string; label: string; enabled: boolean; defaultModel: string }[];
  knowledge: { collections: number; documents: number };
};

const RANGES = [7, 14, 30, 90];

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [days, setDays] = useState(14);

  const load = useCallback((range: number) => {
    fetch(`/api/admin/overview?days=${range}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || "Administrator sign-in is needed.");
        setStats(body);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(days); }, [days, load]);

  const analytics = stats?.analytics;
  return <div className="content">
    <div className="page-heading">
      <div><div className="eyebrow">SYSTEM OVERVIEW · V1.0</div>
        <h1>Good systems make <span className="serif">good work.</span></h1>
        <p>Monitor your independent AI service, providers, keys and document workflows from one place.</p></div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ display: "flex", gap: 4 }} role="group" aria-label="Analytics range">
          {RANGES.map((range) => (
            <button key={range} className={`btn ${days === range ? "btn-primary" : "btn-quiet"}`}
              onClick={() => setDays(range)}>{range}d</button>
          ))}
        </div>
        <a className="btn btn-quiet" href={`/api/admin/overview?days=${days}&format=csv`}>
          <Download size={14} /> Export CSV
        </a>
        <Link href="/playground" className="btn btn-primary"><Sparkles size={15} /> Open Playground</Link>
      </div>
    </div>

    <section className="hero-band">
      <div>
        <div className="eyebrow" style={{ color: "#b7f078" }}>JUNEX PLANS · FROM KES 0</div>
        <h2>Explore models, power your bot, pay in shillings.</h2>
        <p>
          Free gives you {formatDailyLimit(JUNEX_PLANS[0]).toLowerCase()}; Pro is{" "}
          {formatJunexPrice(JUNEX_PLANS[1])}/month for {formatDailyLimit(JUNEX_PLANS[1]).toLowerCase()};
          Enterprise is {formatJunexPrice(JUNEX_PLANS[2])}/month with unlimited requests.
        </p>
      </div>
      <Link href="/pricing" className="btn btn-accent">See pricing <ArrowUpRight size={14} /></Link>
    </section>

    <div className="stats-grid" style={{ marginTop: 14 }}>
      {JUNEX_PLANS.map((plan) => (
        <Link key={plan.slug} href="/pricing" aria-label={`${plan.name} plan pricing`}>
          <Stat icon={<CircleDollarSign size={15} />} label={`${plan.name} plan`}
            value={formatJunexPrice(plan)}
            note={`${plan.priceKesPerMonth > 0 ? "per month · " : ""}${formatDailyLimit(plan)}`} />
        </Link>
      ))}
      <Link href="/status" aria-label="Service status">
        <Stat icon={<HeartPulse size={15} />} label="Service status" value="Live"
          note="Health checks from /api/v1/health" />
      </Link>
    </div>

    <div className="grid-3" style={{ marginTop: 15 }}>
      {[
        { href: "/explorer", icon: <Compass size={15} />, title: "API Explorer",
          text: "Browse configured models and try requests before you write code." },
        { href: "/bots", icon: <MessagesSquare size={15} />, title: "Bots",
          text: "Connect a WhatsApp or web bot to IAN TECH AI with a scoped key." },
        { href: "/pricing", icon: <CircleDollarSign size={15} />, title: "Pricing",
          text: "Junex plans in KES — Free, Pro at KES 350 and Enterprise at KES 1,500." },
        { href: "/status", icon: <HeartPulse size={15} />, title: "Status",
          text: "Live API and database health, checked against the real endpoint." },
        { href: "/settings", icon: <Settings size={15} />, title: "Settings",
          text: "Country (Kenya by default) and light/dark theme for this device." },
        { href: "/docs", icon: <Library size={15} />, title: "API reference",
          text: "Endpoints plus curl, JavaScript and Python examples for Explorer and Bots." },
      ].map((feature) => (
        <Link key={feature.href} href={feature.href} className="card card-pad" aria-label={feature.title}>
          <div className="row-main">
            <span className="row-icon">{feature.icon}</span>
            <div><strong>{feature.title}</strong><small>{feature.text}</small></div>
          </div>
        </Link>
      ))}
    </div>

    {error && <section className="hero-band" style={{ marginTop: 15 }}><div>
      <div className="eyebrow" style={{ color: "#b7f078" }}>FIRST SETUP</div>
      <h2>Claim your admin desk to configure AI.</h2>
      <p>Sign in, complete the one-time administrator setup, then add an upstream provider key.</p></div>
      <Link href="/setup" className="btn btn-accent">Set up administrator <ArrowUpRight size={14} /></Link>
    </section>}

    {stats && <>
      {!stats.totals.schemaReady && <div className="alert" style={{ marginBottom: 14 }}>
        Analytics schema (migration 0003) is not applied yet, so latency and application breakdowns are
        unavailable. Run <code>npm run db:migrate</code> to enable them.
      </div>}
      <div className="stats-grid" style={{ marginTop: 16 }}>
        <Stat icon={<Activity size={15} />} label="API requests" value={stats.totals.requests.toLocaleString()}
          note={`${stats.totals.failures.toLocaleString()} failed · ${(stats.totals.errorRate * 100).toFixed(1)}% error rate`} />
        <Stat icon={<KeyRound size={15} />} label="Active API keys" value={stats.totals.activeKeys.toLocaleString()}
          note={`${stats.totals.applications} registered applications`} />
        <Stat icon={<CircleDollarSign size={15} />} label="Estimated spend" value={`$${stats.totals.estimatedCostUsd.toFixed(4)}`}
          note={`${stats.totals.tokens.toLocaleString()} tokens recorded`} />
        <Stat icon={<Gauge size={15} />} label="Latency"
          value={stats.totals.avgDurationMs == null ? "—" : `${stats.totals.avgDurationMs} ms`}
          note={stats.totals.p95DurationMs == null
            ? `${stats.totals.users} registered users`
            : `avg last ${days}d · p95 ${stats.totals.p95DurationMs} ms`} />
      </div>

      <div className="dashboard-grid">
        <section className="card card-pad">
          <div className="card-title"><div><h2>Usage activity</h2><p>Requests and failures, last {days} days · UTC</p></div>
            <span className="pill">Live metrics</span></div>
          <div className="chart-wrap">{stats.daily.length
            ? <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={stats.daily}>
                  <defs><linearGradient id="requestsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#29957b" stopOpacity={.25} />
                    <stop offset="100%" stopColor="#29957b" stopOpacity={0} />
                  </linearGradient></defs>
                  <CartesianGrid stroke="#edf1ee" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 10, fill: "#809087" }} tickFormatter={(v) => String(v).slice(5)} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: "#809087" }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #e1e9e4", fontSize: 11 }} />
                  <Area type="monotone" dataKey="requests" name="Requests" stroke="#20806d" strokeWidth={2.5} fill="url(#requestsFill)" />
                  <Bar dataKey="failures" name="Failures" fill="#d96a57" radius={[3, 3, 0, 0]} />
                  <Line type="monotone" dataKey="avgDurationMs" name="Avg latency (ms)" stroke="#8a6fd6" strokeWidth={1.5} dot={false} connectNulls />
                </ComposedChart>
              </ResponsiveContainer>
            : <div className="empty"><Activity size={22} /><strong>No API activity yet</strong>
                <p>Create a key and test your first request in the Playground.</p></div>}
          </div>
        </section>

        <section className="card card-pad">
          <div className="card-title"><div><h2>Provider health</h2><p>Configured upstreams and defaults</p></div>
            <Link href="/providers" className="pill">Manage</Link></div>
          {stats.providerHealth.length ? stats.providerHealth.map((provider) => (
            <div className="list-row" key={provider.id}>
              <div className="row-main"><span className="row-icon"><Bot size={15} /></span>
                <div><strong>{provider.label}</strong><small>{provider.provider} · {provider.defaultModel}</small></div></div>
              <span className={`pill ${provider.enabled ? "" : "pill-muted"}`}>{provider.enabled ? "Ready" : "Paused"}</span>
            </div>
          )) : <div className="empty"><Bot size={22} /><strong>No provider configured</strong>
              <p>Add your upstream API key and model list to enable real generation.</p>
              <Link href="/providers" className="btn btn-quiet">Configure provider</Link></div>}
          <div className="list-row">
            <div className="row-main"><span className="row-icon"><Users size={15} /></span>
              <div><strong>{stats.totals.users} registered users</strong><small>Accounts that have signed in</small></div></div>
            <Link href="/billing" className="pill">Billing</Link>
          </div>
          <div className="list-row">
            <div className="row-main"><span className="row-icon"><Library size={15} /></span>
              <div><strong>{stats.knowledge.collections} knowledge collections</strong>
                <small>{stats.knowledge.documents} documents indexed</small></div></div>
            <Link href="/knowledge" className="pill">Open</Link>
          </div>
        </section>
      </div>

      {analytics && <>
        <div className="dashboard-grid">
          <BreakdownCard title="Usage by API key" subtitle={`Last ${days} days`} rows={analytics.byKey} />
          <BreakdownCard title="Usage by application" subtitle="Registered apps such as Schemes" rows={analytics.byApplication}
            emptyText="Assign keys to applications on the API keys page to see per-app usage." />
        </div>
        <div className="dashboard-grid">
          <BreakdownCard title="Usage by endpoint" subtitle={`Last ${days} days`} rows={analytics.byEndpoint} mono />
          <BreakdownCard title="Usage by provider" subtitle={`Last ${days} days`} rows={analytics.byProvider} />
        </div>
        <div className="dashboard-grid">
          <BreakdownCard title="Usage by model" subtitle={`Last ${days} days`} rows={analytics.byModel} />
          <section className="card card-pad">
            <div className="card-title"><div><h2>Popular models</h2><p>Most used models by request count, all time</p></div></div>
            {stats.providers.length ? stats.providers.map((item, index) => (
              <div className="list-row" key={`${item.provider}-${item.model}`}>
                <div className="row-main"><span className="row-icon">{index + 1}</span>
                  <div><strong>{item.model || "(none)"}</strong><small>{item.provider || "—"}</small></div></div>
                <span className="mono">{Number(item.requests).toLocaleString()}</span>
              </div>
            )) : <div className="empty"><span className="row-icon"><Sparkles size={18} /></span>
                <strong>Models appear after the first request</strong>
                <p>Model identity and usage are tracked per provider.</p></div>}
            <div className="alert" style={{ marginTop: 12 }}>
              <ShieldAlert size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
              Educational output requires human review before classroom or official use.
            </div>
          </section>
        </div>
      </>}
    </>}
  </div>;
}

function BreakdownCard({ title, subtitle, rows, mono, emptyText }: {
  title: string; subtitle: string; rows: Breakdown[]; mono?: boolean; emptyText?: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.requests));
  return <section className="card card-pad">
    <div className="card-title"><div><h2>{title}</h2><p>{subtitle}</p></div></div>
    {rows.length ? rows.slice(0, 8).map((row) => (
      <div key={row.label} style={{ padding: "9px 0", borderBottom: "1px solid #eff3f0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 12 }}>
          <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {mono ? <code>{row.label}</code> : row.label}
          </strong>
          <span className="mono">{row.requests.toLocaleString()} req</span>
        </div>
        <div style={{ height: 6, borderRadius: 99, background: "var(--teal-soft)", margin: "7px 0" }}>
          <div style={{ height: "100%", width: `${Math.round((row.requests / max) * 100)}%`, borderRadius: 99, background: "#20806d" }} />
        </div>
        <small style={{ color: "var(--muted)", fontSize: 10 }}>
          {row.tokens.toLocaleString()} tokens · ${row.costUsd.toFixed(4)} · {(row.errorRate * 100).toFixed(1)}% errors
          {row.avgDurationMs != null ? ` · ${row.avgDurationMs} ms avg` : ""}
        </small>
      </div>
    )) : <div className="empty"><strong>No usage in this window</strong>
        <p>{emptyText || "Requests will appear here once keys are used."}</p></div>}
  </section>;
}

function Stat({ icon, label, value, note }: { icon: React.ReactNode; label: string; value: string; note: string }) {
  return <section className="card stat-card">
    <div className="stat-label"><span>{label}</span>{icon}</div>
    <div className="stat-value">{value}</div>
    <div className="stat-note">{note}</div>
  </section>;
}
