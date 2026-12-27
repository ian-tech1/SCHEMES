"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  CircleAlert, Clock, Database, HeartPulse, RefreshCw, Server, ShieldCheck,
} from "lucide-react";

/**
 * Live status from the real health endpoint. The API returns
 * { status, service, version, database, checkedAt } with HTTP 200 when the
 * database is ready and 503 when it is not — both are parsed and shown.
 * Nothing here is simulated: if the fetch fails, the page says so.
 */
type Health = {
  status?: string;
  service?: string;
  version?: string;
  database?: string;
  checkedAt?: string;
};

type Check = {
  at: Date;
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number | null;
  detail: string;
};

const AUTO_REFRESH_SECONDS = 30;

export default function StatusPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [history, setHistory] = useState<Check[]>([]);
  const [checking, setChecking] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  const check = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    const started = performance.now();
    try {
      const response = await fetch("/api/v1/health", {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      const latencyMs = Math.round(performance.now() - started);
      const body = (await response.json().catch(() => ({}))) as Health;
      const ok = response.ok && body.status === "ok";
      setHealth(body);
      setError("");
      setHistory((rows) => [
        {
          at: new Date(),
          ok,
          httpStatus: response.status,
          latencyMs,
          detail: ok
            ? "API and database ready"
            : `Degraded — database ${body.database || "unknown"}`,
        },
        ...rows,
      ].slice(0, 10));
    } catch (cause) {
      const latencyMs = Math.round(performance.now() - started);
      setHealth(null);
      setError(
        cause instanceof Error && cause.name === "TimeoutError"
          ? "The health check timed out after 10 seconds."
          : "Could not reach /api/v1/health. Check your connection and try again.",
      );
      setHistory((rows) => [
        { at: new Date(), ok: false, httpStatus: null, latencyMs, detail: "Unreachable" },
        ...rows,
      ].slice(0, 10));
    } finally {
      inFlight.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => { void check(); }, [check]);
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => { void check(); }, AUTO_REFRESH_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [autoRefresh, check]);

  const latest = history[0];
  const overall = !latest
    ? { label: "Checking…", tone: "pill-muted" }
    : latest.ok
      ? { label: "All systems operational", tone: "" }
      : health
        ? { label: "Degraded", tone: "pill-warn" }
        : { label: "Unreachable", tone: "pill-danger" };

  const rows: { icon: React.ReactNode; name: string; detail: string; state: string; tone: string }[] = [
    {
      icon: <Server size={15} />,
      name: health?.service || "IAN TECH AI API",
      detail: "GET /api/v1/health",
      state: latest ? (health ? (latest.ok ? "Operational" : "Degraded") : "Unreachable") : "Checking…",
      tone: latest?.ok ? "" : health ? "pill-warn" : latest ? "pill-danger" : "pill-muted",
    },
    {
      icon: <Database size={15} />,
      name: "Database",
      detail: health?.database ? `Reported by health check: ${health.database}` : "Reported by the health check",
      state: health?.database === "ready" ? "Ready" : health ? "Unavailable" : latest ? "Unknown" : "Checking…",
      tone: health?.database === "ready" ? "" : health ? "pill-danger" : "pill-muted",
    },
    {
      icon: <ShieldCheck size={15} />,
      name: "API version",
      detail: "Version reported by the service",
      state: health?.version ? health.version.toUpperCase() : "—",
      tone: "pill-muted",
    },
    {
      icon: <Clock size={15} />,
      name: "Response time",
      detail: latest?.latencyMs != null ? "Last health check round-trip" : "Measured on each check",
      state: latest?.latencyMs != null ? `${latest.latencyMs} ms` : "—",
      tone: "pill-muted",
    },
  ];

  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">SERVICE STATUS · LIVE HEALTH CHECK</div>
          <h1>Is IAN TECH AI <span className="serif">up?</span></h1>
          <p>
            Checked live against <code>GET /api/v1/health</code>
            {health?.checkedAt ? <> — server time {new Date(health.checkedAt).toLocaleString()}</> : null}.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span className={`pill ${overall.tone}`} role="status">
            <HeartPulse size={13} /> {overall.label}
          </span>
          <button type="button" className="btn btn-primary" onClick={() => void check()} disabled={checking}>
            <RefreshCw size={14} /> {checking ? "Checking…" : "Check now"}
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 14 }}>
          <CircleAlert size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />{error}
        </div>
      )}

      <section className="card card-pad">
        <div className="card-title">
          <div><h2>Health checks</h2><p>From the public health endpoint — no sign-in needed</p></div>
          <label className="check-row" style={{ alignItems: "center" }}>
            <input
              type="checkbox"
              className="switch"
              checked={autoRefresh}
              onChange={(event) => setAutoRefresh(event.target.checked)}
            />
            Auto-refresh every {AUTO_REFRESH_SECONDS}s
          </label>
        </div>
        {rows.map((row) => (
          <div className="list-row" key={row.name}>
            <div className="row-main">
              <span className="row-icon">{row.icon}</span>
              <div><strong>{row.name}</strong><small>{row.detail}</small></div>
            </div>
            <span className={`pill ${row.tone}`}>{row.state}</span>
          </div>
        ))}
        <p className="field-help" style={{ marginTop: 12 }}>
          Provider/model availability is separate from API health — see{" "}
          <Link href="/providers" style={{ fontWeight: 700 }}>Providers &amp; models</Link> or{" "}
          <code>GET /api/v1/models</code> with a key. Integration guidance is in the{" "}
          <Link href="/docs" style={{ fontWeight: 700 }}>API reference</Link>.
        </p>
      </section>

      <section className="card card-pad" style={{ marginTop: 15 }}>
        <div className="card-title">
          <div><h2>Recent checks</h2><p>This browser session only — newest first</p></div>
        </div>
        {history.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Result</th><th>HTTP</th><th>Latency</th><th>Detail</th></tr></thead>
              <tbody>
                {history.map((entry, index) => (
                  <tr key={`${entry.at.getTime()}-${index}`}>
                    <td>{entry.at.toLocaleTimeString()}</td>
                    <td><span className={`pill ${entry.ok ? "" : "pill-danger"}`}>{entry.ok ? "OK" : "Failed"}</span></td>
                    <td>{entry.httpStatus ?? "—"}</td>
                    <td>{entry.latencyMs != null ? `${entry.latencyMs} ms` : "—"}</td>
                    <td>{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty"><HeartPulse size={22} /><strong>Running the first check…</strong></div>
        )}
      </section>
    </div>
  );
}
