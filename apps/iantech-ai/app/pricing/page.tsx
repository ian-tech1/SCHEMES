import Link from "next/link";
import { ArrowUpRight, Check, Crown, Gauge, Sparkles, Zap } from "lucide-react";
import {
  JUNEX_PLANS,
  formatDailyLimit,
  formatJunexPrice,
  formatRateLimit,
  type JunexPlan,
} from "@/lib/junex-plans";

export const metadata = {
  title: "Pricing — IAN TECH AI",
  description:
    "Junex plans for IAN TECH AI: Free (50 requests/day), Pro (KES 350/month, 10,000 requests/day) and Enterprise (KES 1,500/month, unlimited).",
};

const PLAN_ICONS = { free: Sparkles, pro: Zap, enterprise: Crown } as const;

function limitText(value: number | null, suffix: string): string {
  return value === null ? "Unlimited" : `${value.toLocaleString("en-KE")} ${suffix}`.trim();
}

export default function PricingPage() {
  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">JUNEX PLANS · PRICING IN KES</div>
          <h1>Simple pricing, <span className="serif">Kenyan shillings.</span></h1>
          <p>
            Start free with 50 requests a day. Upgrade when your app, school system or bot
            needs real volume — Pro is KES 350/month for 10,000 requests a day, and
            Enterprise removes the daily cap for KES 1,500/month.
          </p>
        </div>
        <Link href="/billing" className="btn btn-quiet">
          Manage billing <ArrowUpRight size={14} />
        </Link>
      </div>

      <div className="grid-3">
        {JUNEX_PLANS.map((plan) => (
          <PlanCard key={plan.slug} plan={plan} />
        ))}
      </div>

      <section className="card card-pad" style={{ marginTop: 15 }}>
        <div className="card-title">
          <div>
            <h2>Compare plans</h2>
            <p>Daily quotas reset at midnight (Africa/Nairobi). Rate limits protect the service from bursts.</p>
          </div>
          <span className="pill"><Gauge size={13} /> Rate limits included</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Plan</th><th>Price</th><th>Requests/day</th><th>Rate limit</th>
                <th>Concurrent</th><th>API keys</th><th />
              </tr>
            </thead>
            <tbody>
              {JUNEX_PLANS.map((plan) => (
                <tr key={plan.slug}>
                  <td><strong>{plan.name}</strong>{plan.highlighted ? <> <span className="pill">Most popular</span></> : null}</td>
                  <td>{formatJunexPrice(plan)}{plan.priceKesPerMonth > 0 ? "/month" : ""}</td>
                  <td>{plan.requestsPerDay === null ? "Unlimited" : plan.requestsPerDay.toLocaleString("en-KE")}</td>
                  <td>{formatRateLimit(plan)}</td>
                  <td>{limitText(plan.maxConcurrentRequests, "")}</td>
                  <td>{limitText(plan.maxApiKeys, "")}</td>
                  <td><Link href={plan.cta.href} style={{ fontWeight: 700 }}>{plan.cta.label}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="field-help" style={{ marginTop: 12 }}>
          When a limit is reached the API returns <code>429</code> with a <code>Retry-After</code> header —
          back off and retry, or upgrade. Check live usage for your key with{" "}
          <code>GET /api/v1/usage</code> (scope <code>usage:read</code>); see the{" "}
          <Link href="/docs" style={{ fontWeight: 700 }}>API reference</Link> for examples.
        </p>
      </section>

      <div className="grid-2" style={{ marginTop: 15 }}>
        <section className="card card-pad">
          <div className="card-title"><div><h2>How payment works</h2><p>M-Pesa and card, from Billing</p></div></div>
          <div className="stack" style={{ color: "var(--muted)", lineHeight: 1.8, fontSize: 12 }}>
            <p style={{ margin: 0 }}>
              Paid plans are activated from <Link href="/billing" style={{ fontWeight: 700 }}>Billing</Link>,
              where you can pay by M-Pesa STK push or card when those providers are configured,
              and download invoices. The Free plan needs no payment — create a key and start calling.
            </p>
            <p style={{ margin: 0 }}>
              Prices are per month in Kenyan shillings (KES). Enterprise “unlimited” is subject to
              fair use so one account cannot degrade the service for everyone else.
            </p>
          </div>
        </section>
        <section className="card card-pad">
          <div className="card-title"><div><h2>Which plan do I need?</h2><p>Quick guide</p></div></div>
          <div className="stack" style={{ color: "var(--muted)", lineHeight: 1.8, fontSize: 12 }}>
            <p style={{ margin: 0 }}><strong>Free</strong> — testing, prototypes and learning the API in the Explorer.</p>
            <p style={{ margin: 0 }}><strong>Pro</strong> — a live school system, website or WhatsApp bot serving real users daily.</p>
            <p style={{ margin: 0 }}><strong>Enterprise</strong> — multiple products or institutions on one account, with no daily ceiling.</p>
          </div>
        </section>
      </div>
    </div>
  );
}

function PlanCard({ plan }: { plan: JunexPlan }) {
  const Icon = PLAN_ICONS[plan.slug];
  return (
    <section
      className={`card card-pad${plan.highlighted ? " catalogue-selected" : ""}`}
      aria-label={`${plan.name} plan`}
      style={{ display: "flex", flexDirection: "column" }}
    >
      <div className="card-title">
        <div>
          <h2><Icon size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />{plan.name}</h2>
          <p>{plan.tagline}</p>
        </div>
        {plan.highlighted ? <span className="pill">Most popular</span> : null}
      </div>
      <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-.04em" }}>
        {formatJunexPrice(plan)}
        <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 500 }}>
          {plan.priceKesPerMonth > 0 ? " / month" : " forever"}
        </span>
      </div>
      <p style={{ margin: "8px 0 0", color: "var(--teal)", fontSize: 12, fontWeight: 700 }}>
        {formatDailyLimit(plan)} · {formatRateLimit(plan)}
      </p>
      <ul style={{ listStyle: "none", margin: "16px 0", padding: 0, display: "grid", gap: 9, fontSize: 12, color: "var(--muted)" }}>
        {plan.features.map((feature) => (
          <li key={feature} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
            <Check size={14} style={{ color: "var(--teal)", flex: "none", marginTop: 1 }} />{feature}
          </li>
        ))}
      </ul>
      <Link
        href={plan.cta.href}
        className={`btn ${plan.highlighted ? "btn-primary" : "btn-quiet"}`}
        style={{ marginTop: "auto" }}
      >
        {plan.cta.label} <ArrowUpRight size={14} />
      </Link>
    </section>
  );
}
