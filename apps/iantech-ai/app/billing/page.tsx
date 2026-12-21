"use client";

import { useCallback, useEffect, useState } from "react";
import { CircleDollarSign, CreditCard, Receipt, RotateCcw, Smartphone } from "lucide-react";

type Plan = {
  slug: string; name: string; description: string;
  monthlyPriceUsdCents: number; monthlyPriceKesCents: number;
  requestsPerDay: number; tokensPerMonth: number; requestsPerMinute: number | null;
  overageUsdCentsPer1kTokens: number; features: string[]; isActive: boolean;
};
type Subscription = {
  id: string; plan_slug: string; status: string; provider: string;
  current_period_start: string | null; current_period_end: string | null;
  cancel_at_period_end: number;
} | null;
type Invoice = {
  id: string; number: string; status: string; currency: string;
  total_cents: number; amount_paid_cents: number;
  period_start: string | null; period_end: string | null; due_at: string | null;
  line_items: { description: string; amountCents: number }[] | string;
  created_at: string;
};
type Payment = {
  id: string; provider: string; provider_ref: string | null; amount_cents: number;
  currency: string; status: string; phone_masked: string; failure_reason: string; created_at: string;
};
type Overview = {
  schemaReady: boolean;
  providers: {
    stripe: { configured: boolean; missing: string[] };
    mpesa: { configured: boolean; missing: string[] };
  };
  plans: Plan[];
  subscription: Subscription;
  invoices: Invoice[];
  payments: Payment[];
  creditBalanceTokens: number;
  creditEntries: { id: string; delta_tokens: number; reason: string; created_at: string }[];
  periodUsage: {
    periodStart: string; periodEnd: string; requests: number; tokens: number;
    estimatedCostUsd: number; failures: number; plan: Plan | null;
  };
};

function money(cents: number, currency: string) {
  return `${currency} ${(Number(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function lineItems(invoice: Invoice): { description: string; amountCents: number }[] {
  if (Array.isArray(invoice.line_items)) return invoice.line_items;
  try { return JSON.parse(invoice.line_items || "[]"); } catch { return []; }
}

export default function BillingPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState("");
  const [creditTokens, setCreditTokens] = useState("");
  const [creditReason, setCreditReason] = useState("Manual grant");
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [planForm, setPlanForm] = useState({ usd: "", kes: "", rpd: "", tpm: "", rpm: "", overage: "" });

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/billing/overview", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Admin sign-in required.");
      setData(body.data);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load billing.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function request(url: string, init?: RequestInit) {
    const response = await fetch(url, { headers: { "content-type": "application/json" }, ...init });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error?.message || "Request failed.");
    return body;
  }
  async function act(action: () => Promise<void>) {
    setBusy(true); setMessage(""); setNotice("");
    try { await action(); await load(); } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed.");
    } finally { setBusy(false); }
  }

  const subscribeFree = (plan: Plan) => void act(async () => {
    await request("/api/billing/subscription", { method: "POST", body: JSON.stringify({ planSlug: plan.slug }) });
    setNotice(`${plan.name} plan activated. Its limits now apply on top of each key's quotas.`);
  });

  const subscribeManual = (plan: Plan) => {
    if (!window.confirm(`Activate ${plan.name} manually? An open invoice will be issued; use this only when payment was received outside Stripe/M-Pesa.`)) return;
    void act(async () => {
      await request("/api/billing/subscription", {
        method: "POST",
        body: JSON.stringify({ planSlug: plan.slug, activateManually: true }),
      });
      setNotice(`${plan.name} activated manually. The invoice below remains open until paid.`);
    });
  };

  const payStripe = (input: { planSlug?: string; invoiceId?: string }) => void act(async () => {
    const body = await request("/api/billing/checkout/stripe", { method: "POST", body: JSON.stringify(input) });
    window.location.href = body.data.checkoutUrl;
  });

  const payMpesa = (input: { planSlug?: string; invoiceId?: string }) => {
    if (!phone.trim()) { setMessage("Enter the M-Pesa phone number first."); return; }
    void act(async () => {
      const body = await request("/api/billing/checkout/mpesa", {
        method: "POST",
        body: JSON.stringify({ ...input, phone }),
      });
      setNotice(body.data.message || "STK push sent. Approve it on your phone; the subscription activates when Daraja confirms.");
    });
  };

  const cancel = () => {
    if (!window.confirm("Cancel at the end of the current period?")) return;
    void act(async () => {
      await request("/api/billing/subscription/cancel", { method: "POST", body: JSON.stringify({}) });
      setNotice("Subscription will cancel at period end.");
    });
  };

  const generateInvoice = (currency: "USD" | "KES") => void act(async () => {
    const body = await request("/api/billing/invoices/generate", {
      method: "POST",
      body: JSON.stringify({ currency }),
    });
    setNotice(
      `Invoice ${body.data.invoice.number} generated from ${body.data.usage.requests.toLocaleString()} requests / ` +
      `${body.data.usage.tokens.toLocaleString()} tokens this month.`,
    );
  });

  const grantCredits = (event: React.FormEvent) => {
    event.preventDefault();
    void act(async () => {
      const body = await request("/api/billing/credits", {
        method: "POST",
        body: JSON.stringify({ deltaTokens: Number(creditTokens), reason: creditReason }),
      });
      setCreditTokens("");
      setNotice(`Credit balance is now ${Number(body.data.balance).toLocaleString()} tokens.`);
    });
  };

  const startEditPlan = (plan: Plan) => {
    setEditingPlan(plan);
    setPlanForm({
      usd: String(plan.monthlyPriceUsdCents / 100),
      kes: String(plan.monthlyPriceKesCents / 100),
      rpd: String(plan.requestsPerDay),
      tpm: String(plan.tokensPerMonth),
      rpm: plan.requestsPerMinute == null ? "" : String(plan.requestsPerMinute),
      overage: String(plan.overageUsdCentsPer1kTokens),
    });
  };

  const savePlan = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingPlan) return;
    void act(async () => {
      await request(`/api/billing/plans/${editingPlan.slug}`, {
        method: "PATCH",
        body: JSON.stringify({
          monthlyPriceUsdCents: Math.round(Number(planForm.usd) * 100),
          monthlyPriceKesCents: Math.round(Number(planForm.kes) * 100),
          requestsPerDay: Number(planForm.rpd),
          tokensPerMonth: Number(planForm.tpm),
          requestsPerMinute: planForm.rpm ? Number(planForm.rpm) : null,
          overageUsdCentsPer1kTokens: Number(planForm.overage),
        }),
      });
      setNotice(`${editingPlan.name} plan updated.`);
      setEditingPlan(null);
    });
  };

  const sub = data?.subscription;
  const usage = data?.periodUsage;
  const planTokens = usage?.plan?.tokensPerMonth;
  const usagePercent = planTokens ? Math.min(100, Math.round((usage!.tokens / planTokens) * 100)) : null;

  return <div className="content">
    <div className="page-heading">
      <div><div className="eyebrow">BILLING</div><h1>Plans, usage &amp; invoices</h1>
        <p>Plan limits tighten per-key quotas; invoices are generated from real recorded usage. Credits are token-denominated and absorb overage first.</p></div>
      <button className="btn btn-quiet" onClick={() => void load()}><RotateCcw size={14} /> Refresh</button>
    </div>

    {message && <div className="alert alert-error" style={{ marginBottom: 14 }}>{message}</div>}
    {notice && <div className="alert alert-success" style={{ marginBottom: 14 }}>{notice}</div>}
    {data && !data.schemaReady && <div className="alert" style={{ marginBottom: 14 }}>
      Billing tables are not in the database yet. Run migration <code>0003_keys_billing_analytics.sql</code> (<code>npm run db:migrate</code>) to enable subscriptions, invoices and credits. Plan defaults below are shown for reference only.
    </div>}
    {data && data.schemaReady && (!data.providers.stripe.configured || !data.providers.mpesa.configured) && (
      <div className="alert" style={{ marginBottom: 14 }}>
        {!data.providers.stripe.configured && <>Card payments are not configured — set <code>{data.providers.stripe.missing.join(", ")}</code>. </>}
        {!data.providers.mpesa.configured && <>M-Pesa is not configured — set <code>{data.providers.mpesa.missing.join(", ")}</code>.</>}
      </div>
    )}

    {data && <>
      <div className="stats-grid">
        <section className="card stat-card"><div className="stat-label"><span>Current plan</span><CircleDollarSign size={15} /></div>
          <div className="stat-value">{sub ? sub.plan_slug : "None"}</div>
          <div className="stat-note">{sub ? `${sub.status}${sub.current_period_end ? ` · until ${new Date(sub.current_period_end).toLocaleDateString()}` : ""}${Number(sub.cancel_at_period_end) ? " · cancels at period end" : ""}` : "Key quotas only"}</div></section>
        <section className="card stat-card"><div className="stat-label"><span>Period usage</span><Receipt size={15} /></div>
          <div className="stat-value">{usage ? usage.tokens.toLocaleString() : "0"}</div>
          <div className="stat-note">tokens · {usage?.requests.toLocaleString()} requests{usagePercent != null ? ` · ${usagePercent}% of plan` : ""}</div></section>
        <section className="card stat-card"><div className="stat-label"><span>Estimated provider cost</span><CircleDollarSign size={15} /></div>
          <div className="stat-value">${usage ? usage.estimatedCostUsd.toFixed(4) : "0.0000"}</div>
          <div className="stat-note">this period, from usage events</div></section>
        <section className="card stat-card"><div className="stat-label"><span>Credit balance</span><CreditCard size={15} /></div>
          <div className="stat-value">{data.creditBalanceTokens.toLocaleString()}</div>
          <div className="stat-note">tokens available for overage</div></section>
      </div>

      {sub && sub.status !== "canceled" && !Number(sub.cancel_at_period_end) && (
        <div style={{ marginTop: 14 }}><button className="btn btn-quiet" disabled={busy} onClick={cancel}>Cancel subscription at period end</button></div>
      )}

      <section className="card card-pad" style={{ marginTop: 16 }}>
        <div className="card-title"><div><h2>Pay with M-Pesa</h2><p>Phone number for STK Push prompts (Kenya).</p></div><Smartphone size={17} /></div>
        <div className="field" style={{ maxWidth: 320 }}>
          <label htmlFor="mpesa-phone">M-Pesa phone</label>
          <input id="mpesa-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07XXXXXXXX" inputMode="tel" />
        </div>
      </section>

      <div className="dashboard-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))" }}>
        {data.plans.filter((plan) => plan.isActive).map((plan) => {
          const isCurrent = sub?.plan_slug === plan.slug && ["active", "trialing"].includes(sub.status);
          const isFree = plan.monthlyPriceUsdCents <= 0 && plan.monthlyPriceKesCents <= 0;
          return <section className="card card-pad" key={plan.slug}>
            <div className="card-title"><div><h2>{plan.name}</h2><p>{plan.description}</p></div>
              {isCurrent && <span className="pill">Current</span>}</div>
            <div className="stat-value" style={{ fontSize: 24 }}>
              {isFree ? "Free" : `${money(plan.monthlyPriceUsdCents, "USD")}/mo`}
            </div>
            {!isFree && <p className="field-help">or {money(plan.monthlyPriceKesCents, "KES")}/mo via M-Pesa</p>}
            <div className="stack" style={{ gap: 6, margin: "12px 0" }}>
              {plan.features.map((feature) => <div key={feature} style={{ fontSize: 12 }}>✓ {feature}</div>)}
              {plan.overageUsdCentsPer1kTokens > 0 && <div style={{ fontSize: 12 }}>Overage: {plan.overageUsdCentsPer1kTokens}¢ per 1k tokens</div>}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {isFree
                ? <button className="btn btn-primary" disabled={busy || isCurrent || !data.schemaReady} onClick={() => subscribeFree(plan)}>Activate Free</button>
                : <>
                    <button className="btn btn-primary" disabled={busy || isCurrent || !data.providers.stripe.configured}
                      title={data.providers.stripe.configured ? "" : "Stripe is not configured"}
                      onClick={() => payStripe({ planSlug: plan.slug })}>Pay by card</button>
                    <button className="btn btn-quiet" disabled={busy || isCurrent || !data.providers.mpesa.configured}
                      title={data.providers.mpesa.configured ? "" : "M-Pesa is not configured"}
                      onClick={() => payMpesa({ planSlug: plan.slug })}>Pay with M-Pesa</button>
                    <button className="btn btn-quiet" disabled={busy || isCurrent || !data.schemaReady} onClick={() => subscribeManual(plan)}>Activate manually</button>
                  </>}
              <button className="btn btn-quiet" disabled={busy || !data.schemaReady} onClick={() => startEditPlan(plan)}>Edit pricing</button>
            </div>
          </section>;
        })}
      </div>

      {editingPlan && <section className="card card-pad" style={{ marginTop: 16 }}>
        <div className="card-title"><div><h2>Edit {editingPlan.name} plan</h2><p>Prices and quotas are admin-configurable; existing invoices keep their amounts.</p></div>
          <button className="btn btn-quiet" onClick={() => setEditingPlan(null)}>Cancel</button></div>
        <form className="stack" onSubmit={savePlan}>
          <div className="form-grid">
            <div className="field"><label htmlFor="plan-usd">Monthly price (USD)</label>
              <input id="plan-usd" type="number" min={0} step="0.01" value={planForm.usd} onChange={(e) => setPlanForm({ ...planForm, usd: e.target.value })} required /></div>
            <div className="field"><label htmlFor="plan-kes">Monthly price (KES)</label>
              <input id="plan-kes" type="number" min={0} step="1" value={planForm.kes} onChange={(e) => setPlanForm({ ...planForm, kes: e.target.value })} required /></div>
            <div className="field"><label htmlFor="plan-rpd">Requests per day</label>
              <input id="plan-rpd" type="number" min={1} value={planForm.rpd} onChange={(e) => setPlanForm({ ...planForm, rpd: e.target.value })} required /></div>
            <div className="field"><label htmlFor="plan-tpm">Tokens per month</label>
              <input id="plan-tpm" type="number" min={1} value={planForm.tpm} onChange={(e) => setPlanForm({ ...planForm, tpm: e.target.value })} required /></div>
            <div className="field"><label htmlFor="plan-rpm">Requests per minute</label>
              <input id="plan-rpm" type="number" min={1} value={planForm.rpm} onChange={(e) => setPlanForm({ ...planForm, rpm: e.target.value })} placeholder="No limit" /></div>
            <div className="field"><label htmlFor="plan-overage">Overage (USD cents per 1k tokens)</label>
              <input id="plan-overage" type="number" min={0} value={planForm.overage} onChange={(e) => setPlanForm({ ...planForm, overage: e.target.value })} required /></div>
          </div>
          <button className="btn btn-primary" disabled={busy}>Save plan</button>
        </form>
      </section>}

      <div className="dashboard-grid">
        <section className="card"><div className="card-pad">
          <div className="card-title"><div><h2>Invoices</h2><p>Plan fees and usage-based overage from real usage events.</p></div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn btn-quiet" disabled={busy || !data.schemaReady} onClick={() => generateInvoice("USD")}>Generate USD invoice</button>
              <button className="btn btn-quiet" disabled={busy || !data.schemaReady} onClick={() => generateInvoice("KES")}>Generate KES invoice</button>
            </div></div>
          <div className="table-wrap"><table>
            <thead><tr><th>Invoice</th><th>Lines</th><th>Total</th><th>Status</th><th /></tr></thead>
            <tbody>{data.invoices.map((invoice) => (
              <tr key={invoice.id}>
                <td><strong>{invoice.number}</strong><br /><small>{new Date(invoice.created_at).toLocaleDateString()}
                  {invoice.period_start && invoice.period_end
                    ? ` · ${new Date(invoice.period_start).toLocaleDateString()} – ${new Date(invoice.period_end).toLocaleDateString()}`
                    : ""}</small></td>
                <td>{lineItems(invoice).map((item, index) => (
                  <div key={index} style={{ fontSize: 11 }}>{item.description} — {money(item.amountCents, invoice.currency)}</div>
                ))}</td>
                <td>{money(invoice.total_cents, invoice.currency)}
                  {Number(invoice.amount_paid_cents) > 0 && Number(invoice.amount_paid_cents) < Number(invoice.total_cents)
                    ? <><br /><small>{money(invoice.amount_paid_cents, invoice.currency)} paid</small></> : null}</td>
                <td><span className={`pill ${invoice.status === "paid" ? "" : invoice.status === "open" ? "pill-warn" : "pill-muted"}`}>{invoice.status}</span></td>
                <td>{invoice.status === "open" && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button className="btn btn-quiet" disabled={busy || !data.providers.stripe.configured} onClick={() => payStripe({ invoiceId: invoice.id })}>Card</button>
                  <button className="btn btn-quiet" disabled={busy || !data.providers.mpesa.configured || invoice.currency !== "KES"}
                    title={invoice.currency !== "KES" ? "M-Pesa pays KES invoices only" : ""} onClick={() => payMpesa({ invoiceId: invoice.id })}>M-Pesa</button>
                </div>}</td>
              </tr>
            ))}</tbody>
          </table>{data.invoices.length === 0 && <div className="empty"><Receipt size={20} /><strong>No invoices yet</strong><p>Subscribe to a paid plan or generate a usage invoice.</p></div>}</div>
        </div></section>

        <div className="stack">
          <section className="card card-pad">
            <div className="card-title"><div><h2>Token credits</h2><p>Balance {data.creditBalanceTokens.toLocaleString()} tokens. Credits absorb invoice overage before money is charged.</p></div></div>
            <form className="stack" onSubmit={grantCredits}>
              <div className="field"><label htmlFor="credit-tokens">Tokens (negative to adjust down)</label>
                <input id="credit-tokens" type="number" value={creditTokens} onChange={(e) => setCreditTokens(e.target.value)} placeholder="1000000" required /></div>
              <div className="field"><label htmlFor="credit-reason">Reason</label>
                <input id="credit-reason" value={creditReason} onChange={(e) => setCreditReason(e.target.value)} required /></div>
              <button className="btn btn-primary" disabled={busy || !creditTokens || !data.schemaReady}>Apply credit adjustment</button>
            </form>
            {data.creditEntries.length > 0 && <div style={{ marginTop: 12 }}>
              {data.creditEntries.map((entry) => (
                <div className="list-row" key={entry.id}>
                  <div className="row-main"><div><strong>{Number(entry.delta_tokens) > 0 ? "+" : ""}{Number(entry.delta_tokens).toLocaleString()} tokens</strong>
                    <small>{entry.reason}</small></div></div>
                  <small>{new Date(entry.created_at).toLocaleDateString()}</small>
                </div>
              ))}
            </div>}
          </section>

          <section className="card card-pad">
            <div className="card-title"><div><h2>Payments</h2><p>Stripe and M-Pesa attempts, newest first.</p></div></div>
            {data.payments.length ? data.payments.map((payment) => (
              <div className="list-row" key={payment.id}>
                <div className="row-main"><div>
                  <strong>{money(payment.amount_cents, payment.currency)} · {payment.provider}</strong>
                  <small>{new Date(payment.created_at).toLocaleString()}
                    {payment.phone_masked ? ` · ${payment.phone_masked}` : ""}
                    {payment.provider_ref ? ` · ${payment.provider_ref}` : ""}
                    {payment.failure_reason ? ` · ${payment.failure_reason}` : ""}</small>
                </div></div>
                <span className={`pill ${payment.status === "succeeded" ? "" : payment.status === "pending" ? "pill-warn" : "pill-muted"}`}>{payment.status}</span>
              </div>
            )) : <div className="empty"><strong>No payments yet</strong><p>Completed checkouts and STK pushes appear here.</p></div>}
          </section>
        </div>
      </div>
    </>}
  </div>;
}
