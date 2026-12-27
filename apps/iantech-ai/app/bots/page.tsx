"use client";

import { useMemo, useRef, useState } from "react";
import {
  Bot,
  Coins,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Gift,
  MessageCircle,
  Search,
  Server,
  Smartphone,
  Wallet,
} from "lucide-react";
import {
  BOT_PANEL_URL,
  COIN_PACKS,
  DYNO_TIERS,
  configCompleteness,
  estimateRuntimeDays,
  filterTemplates,
  formatKes,
  getCoinPack,
  getDyno,
  getTemplate,
  kesPerCoin,
  maskSession,
  previewReferralCode,
  summarizeDeployConfig,
  templateCategories,
  validateDeployConfig,
  validateWalletTopUp,
  type BotPlatform,
  type BotTemplate,
} from "@/lib/bot-hosting";

const PLATFORMS: { id: BotPlatform | "all"; label: string }[] = [
  { id: "all", label: "All platforms" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "telegram", label: "Telegram" },
  { id: "discord", label: "Discord" },
];

function platformLabel(platform: BotPlatform) {
  return platform === "whatsapp" ? "WhatsApp" : platform === "telegram" ? "Telegram" : "Discord";
}

export default function BotsPage() {
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<BotPlatform | "all">("all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<"name" | "setup" | "cheapest">("name");

  const [templateId, setTemplateId] = useState("ian-tech-whatsapp");
  const [botName, setBotName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [prefix, setPrefix] = useState(".");
  const [session, setSession] = useState("");
  const [showSession, setShowSession] = useState(false);
  const [dynoId, setDynoId] = useState<string>("standard");
  const [coinPackId, setCoinPackId] = useState<string>("popular");
  const [checked, setChecked] = useState(false);

  const [mpesaPhone, setMpesaPhone] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [walletChecked, setWalletChecked] = useState(false);
  const [copied, setCopied] = useState(false);

  const formRef = useRef<HTMLDivElement>(null);

  const templates = useMemo(
    () => filterTemplates({ query, platform, category, sort }),
    [query, platform, category, sort],
  );
  const template = getTemplate(templateId);
  const dyno = getDyno(dynoId);
  const pack = getCoinPack(coinPackId);

  const config = { templateId, botName, ownerName, ownerPhone, prefix, session, dynoId, coinPackId };
  const result = validateDeployConfig(config);
  const summary = summarizeDeployConfig(config);
  const completeness = configCompleteness(config);
  const wallet = validateWalletTopUp({ coinPackId, mpesaPhone, referralCode });
  const myReferralCode = previewReferralCode(botName || ownerName);

  function chooseTemplate(t: BotTemplate) {
    setTemplateId(t.id);
    setPrefix(t.defaultPrefix);
    setDynoId(t.recommendedDyno);
    setChecked(false);
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function copyReferral() {
    try {
      await navigator.clipboard.writeText(myReferralCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">Bot hosting</span>
          <h1>Deploy a bot that stays online</h1>
          <p>
            Pick a WhatsApp, Telegram or Discord template, size its dyno in coins per day, then finish
            the real deploy — pairing included — in the IanTech Bot Host panel.
          </p>
        </div>
        <a className="btn btn-accent" href={BOT_PANEL_URL} target="_blank" rel="noreferrer">
          Open real panel <ExternalLink size={14} />
        </a>
      </div>

      <div className="alert" role="note" style={{ marginBottom: 16 }}>
        <strong>Honest status:</strong> this page is the catalogue and config preview. Bots are actually
        created, paired and run in the live panel at{" "}
        <a href={BOT_PANEL_URL} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
          panel-production-0099f922.up.railway.app
        </a>
        . Nothing you type here is sent or stored — especially session IDs and tokens, which belong only
        in the panel.
      </div>

      {/* ---- Local-preview dashboard stats ---- */}
      <section aria-label="Local preview dashboard" style={{ marginBottom: 22 }}>
        <div className="toolbar">
          <strong style={{ fontSize: 13 }}>Dashboard preview</strong>
          <span className="pill pill-warn">Local form state only — not live panel or account data</span>
        </div>
        <div className="stats-grid">
          <div className="card stat-card">
            <div className="stat-label"><span>Selected template</span><Bot size={15} /></div>
            <div className="stat-value" style={{ fontSize: 20 }}>{template?.name ?? "None"}</div>
            <div className="stat-note">{template ? `${platformLabel(template.platform)} · ${template.category}` : "Pick one below"}</div>
          </div>
          <div className="card stat-card">
            <div className="stat-label"><span>Dyno burn</span><Server size={15} /></div>
            <div className="stat-value">{dyno ? `${dyno.coinsPerDay}` : "—"}</div>
            <div className="stat-note">coins/day on {dyno?.name ?? "—"} dyno</div>
          </div>
          <div className="card stat-card">
            <div className="stat-label"><span>Pack runtime</span><Coins size={15} /></div>
            <div className="stat-value">{pack && dyno ? estimateRuntimeDays(pack.coins, dyno.id) : "—"}</div>
            <div className="stat-note">days from {pack ? `${pack.name} (${pack.coins} coins)` : "a coin pack"}</div>
          </div>
          <div className="card stat-card">
            <div className="stat-label"><span>Config completeness</span><MessageCircle size={15} /></div>
            <div className="stat-value">{completeness}%</div>
            <div className="stat-note">of the deploy form below, in your browser</div>
          </div>
        </div>
      </section>

      {/* ---- Templates gallery ---- */}
      <section aria-label="Bot templates" style={{ marginBottom: 22 }}>
        <div className="toolbar">
          <strong style={{ fontSize: 15 }}>Templates</strong>
          <span className="pill pill-muted">{templates.length} shown</span>
        </div>
        <div className="card card-pad" style={{ marginBottom: 14 }}>
          <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))" }}>
            <div className="field">
              <label htmlFor="bot-search"><Search size={12} /> Search templates</label>
              <input
                id="bot-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g. school, polls, media…"
              />
            </div>
            <div className="field">
              <label htmlFor="bot-category">Category</label>
              <select id="bot-category" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="all">All categories</option>
                {templateCategories().map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="bot-sort">Sort by</label>
              <select id="bot-sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                <option value="name">Name</option>
                <option value="setup">Fastest setup</option>
                <option value="cheapest">Cheapest recommended dyno</option>
              </select>
            </div>
          </div>
          <div className="inline-actions" style={{ marginTop: 12 }} role="group" aria-label="Filter by platform">
            {PLATFORMS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`btn btn-sm ${platform === p.id ? "btn-primary" : "btn-quiet"}`}
                aria-pressed={platform === p.id}
                onClick={() => setPlatform(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {templates.length === 0 ? (
          <div className="card empty">
            <Bot size={22} />
            <strong>No templates match</strong>
            <p>Try a different search word, or clear the platform and category filters.</p>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => { setQuery(""); setPlatform("all"); setCategory("all"); }}
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="grid-3">
            {templates.map((t) => {
              const rec = getDyno(t.recommendedDyno);
              const selected = t.id === templateId;
              return (
                <article key={t.id} className={`card card-pad ${selected ? "catalogue-selected" : ""}`}>
                  <div className="inline-actions" style={{ justifyContent: "space-between" }}>
                    <span className="pill">{platformLabel(t.platform)}</span>
                    <span className="pill pill-muted">{t.category}</span>
                  </div>
                  <h3 style={{ margin: "12px 0 4px", fontSize: 16 }}>{t.name}</h3>
                  <p style={{ color: "var(--muted)", lineHeight: 1.55, marginBottom: 10 }}>{t.tagline}</p>
                  <ul style={{ margin: "0 0 12px", paddingLeft: 16, lineHeight: 1.7, color: "#3e5149", fontSize: 12 }}>
                    {t.features.slice(0, 3).map((f) => <li key={f}>{f}</li>)}
                  </ul>
                  <p className="field-help">
                    ~{t.setupMinutes} min setup · {t.difficulty} · prefix <code>{t.defaultPrefix}</code> ·
                    recommended {rec?.name} ({rec?.coinsPerDay} coins/day)
                  </p>
                  <button
                    type="button"
                    className={`btn ${selected ? "btn-primary" : "btn-accent"}`}
                    style={{ marginTop: 12, width: "100%" }}
                    onClick={() => chooseTemplate(t)}
                  >
                    {selected ? "Selected — configure below" : `Deploy ${t.name}`}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ---- Deploy config form ---- */}
      <div ref={formRef} className="grid-2" style={{ alignItems: "start", marginBottom: 22 }}>
        <section className="card card-pad" aria-label="Deploy configuration">
          <div className="card-title">
            <div>
              <h2>Deploy configuration</h2>
              <p>Preview and validate here; the deploy itself happens in the panel.</p>
            </div>
            <span className="pill">{template ? platformLabel(template.platform) : "—"}</span>
          </div>

          <form
            onSubmit={(e) => { e.preventDefault(); setChecked(true); }}
            noValidate
          >
            <div className="form-grid">
              <div className="field">
                <label htmlFor="bot-template">Template</label>
                <select
                  id="bot-template"
                  value={templateId}
                  onChange={(e) => {
                    const t = getTemplate(e.target.value);
                    if (t) chooseTemplate(t);
                  }}
                >
                  {filterTemplates({}).map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({platformLabel(t.platform)})</option>
                  ))}
                </select>
                {checked && result.errors.templateId && <span className="field-help" role="alert">{result.errors.templateId}</span>}
              </div>
              <div className="field">
                <label htmlFor="bot-name">Bot name</label>
                <input id="bot-name" value={botName} onChange={(e) => setBotName(e.target.value)} placeholder="e.g. IAN TECH Bot" autoComplete="off" />
                {checked && result.errors.botName && <span className="field-help" role="alert">{result.errors.botName}</span>}
              </div>
              <div className="field">
                <label htmlFor="owner-name">Owner name</label>
                <input id="owner-name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Your name" autoComplete="name" />
                {checked && result.errors.ownerName && <span className="field-help" role="alert">{result.errors.ownerName}</span>}
              </div>
              <div className="field">
                <label htmlFor="owner-phone">Owner number</label>
                <input id="owner-phone" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="0712 345 678" inputMode="tel" autoComplete="tel" />
                <span className="field-help">
                  {result.normalized.ownerPhone
                    ? `Normalised: ${result.normalized.ownerPhone}`
                    : "Kenyan 07…/01… or international +254… format."}
                </span>
                {checked && result.errors.ownerPhone && <span className="field-help" role="alert">{result.errors.ownerPhone}</span>}
              </div>
              <div className="field">
                <label htmlFor="bot-prefix">Command prefix</label>
                <input id="bot-prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={3} placeholder="." autoComplete="off" />
                <span className="field-help">1–3 symbols, e.g. <code>.</code> <code>!</code> <code>/</code> — commands look like <code>{prefix || "."}menu</code></span>
                {checked && result.errors.prefix && <span className="field-help" role="alert">{result.errors.prefix}</span>}
              </div>
              <div className="field">
                <label htmlFor="bot-session">{template?.sessionLabel ?? "Session / token"} (optional here)</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    id="bot-session"
                    type={showSession ? "text" : "password"}
                    value={session}
                    onChange={(e) => setSession(e.target.value)}
                    placeholder="Leave blank — add it in the panel"
                    autoComplete="off"
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    aria-label={showSession ? "Hide session" : "Show session"}
                    onClick={() => setShowSession((s) => !s)}
                  >
                    {showSession ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <span className="field-help">
                  Masked preview: <code>{maskSession(session)}</code>. This page never sends or stores it —
                  paste the real value only in the panel, and never share it with anyone.
                </span>
                {checked && result.errors.session && <span className="field-help" role="alert">{result.errors.session}</span>}
              </div>
            </div>

            <fieldset style={{ border: 0, padding: 0, margin: "18px 0 0" }}>
              <legend style={{ fontWeight: 700, fontSize: 12, marginBottom: 8 }}>Dyno size (coins/day)</legend>
              <div className="grid-2">
                {DYNO_TIERS.map((d) => (
                  <label
                    key={d.id}
                    className={`card card-pad ${dynoId === d.id ? "catalogue-selected" : ""}`}
                    style={{ cursor: "pointer", display: "block" }}
                  >
                    <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <input type="radio" name="dyno" value={d.id} checked={dynoId === d.id} onChange={() => setDynoId(d.id)} />
                      <strong>{d.name}</strong>
                      <span className="pill">{d.coinsPerDay} coins/day</span>
                      {template?.recommendedDyno === d.id && <span className="pill pill-warn">Recommended</span>}
                    </span>
                    <span className="field-help" style={{ display: "block", marginTop: 6 }}>
                      {d.ramMb} MB RAM · {d.cpu} · {d.storageMb} MB storage. {d.blurb}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="inline-actions" style={{ marginTop: 18 }}>
              <button type="submit" className="btn btn-primary">Check configuration</button>
              <a className="btn btn-accent" href={BOT_PANEL_URL} target="_blank" rel="noreferrer">
                Continue in real panel <ExternalLink size={14} />
              </a>
            </div>
          </form>

          {checked && (
            <div style={{ marginTop: 14 }} aria-live="polite">
              {result.ok ? (
                <div className="alert alert-success">
                  Configuration looks ready. Open the panel, register/sign in, choose{" "}
                  <strong>{template?.name}</strong>, and enter these same values there — pairing and the
                  actual deploy happen in the panel, not on this page.
                </div>
              ) : (
                <div className="alert alert-error">
                  Fix the highlighted fields above, then check again.
                </div>
              )}
              {result.warnings.map((w) => (
                <div key={w} className="alert" style={{ marginTop: 8 }}>{w}</div>
              ))}
            </div>
          )}
        </section>

        {/* ---- Summary ---- */}
        <section className="card card-pad" aria-label="Configuration summary">
          <div className="card-title">
            <div>
              <h2>Summary</h2>
              <p>Local preview from the form — session shown masked only.</p>
            </div>
          </div>
          {summary ? (
            <div>
              {[
                ["Template", `${summary.templateName} (${platformLabel(summary.platform)})`],
                ["Bot name", summary.botName || "—"],
                ["Owner", summary.ownerName || "—"],
                ["Owner number", summary.ownerPhone ?? "—"],
                ["Prefix", summary.prefix || "—"],
                ["Session / token", summary.sessionMasked],
                ["Dyno", `${summary.dynoName} · ${summary.coinsPerDay} coins/day`],
                ["Coin pack", summary.packName ? `${summary.packName} · ${summary.packCoins} coins · ${formatKes(summary.packPriceKes ?? 0)}` : "—"],
                ["Estimated runtime", summary.estimatedDays > 0 ? `~${summary.estimatedDays} days on this dyno` : "—"],
              ].map(([label, value]) => (
                <div key={label} className="list-row">
                  <span style={{ color: "var(--muted)", fontSize: 12 }}>{label}</span>
                  <strong style={{ fontSize: 12, textAlign: "right" }}>{value}</strong>
                </div>
              ))}
              <p className="field-help" style={{ marginTop: 12 }}>
                Runtime is an estimate from pack coins ÷ dyno coins/day; the panel wallet is the source
                of truth for your real balance and remaining days.
              </p>
            </div>
          ) : (
            <p className="field-help">Choose a template and dyno to see the summary.</p>
          )}
        </section>
      </div>

      {/* ---- Wallet & referral ---- */}
      <div className="grid-2" style={{ alignItems: "start" }}>
        <section className="card card-pad" aria-label="Coin wallet">
          <div className="card-title">
            <div>
              <h2><Wallet size={15} /> Coin wallet</h2>
              <p>Coin packs priced in KES. Dynos burn coins daily.</p>
            </div>
          </div>
          <div className="grid-2">
            {COIN_PACKS.map((p) => (
              <label
                key={p.id}
                className={`card card-pad ${coinPackId === p.id ? "catalogue-selected" : ""}`}
                style={{ cursor: "pointer", display: "block" }}
              >
                <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <input type="radio" name="coin-pack" value={p.id} checked={coinPackId === p.id} onChange={() => setCoinPackId(p.id)} />
                  <strong>{p.name}</strong>
                  {p.id === "popular" && <span className="pill">Popular</span>}
                </span>
                <span style={{ display: "block", marginTop: 8, fontSize: 18, fontWeight: 700 }}>
                  {p.coins.toLocaleString()} coins
                </span>
                <span className="field-help" style={{ display: "block", marginTop: 4 }}>
                  {formatKes(p.priceKes)} · ≈ KES {kesPerCoin(p).toFixed(2)}/coin
                  {p.bonusCoins > 0 ? ` · incl. ${p.bonusCoins} bonus` : ""}. {p.note}
                  {dyno ? ` Runs a ${dyno.name} dyno ~${estimateRuntimeDays(p.coins, dyno.id)} days.` : ""}
                </span>
              </label>
            ))}
          </div>

          <div className="form-grid" style={{ marginTop: 16 }}>
            <div className="field">
              <label htmlFor="mpesa-phone"><Smartphone size={12} /> M-Pesa number</label>
              <input id="mpesa-phone" value={mpesaPhone} onChange={(e) => setMpesaPhone(e.target.value)} placeholder="0712 345 678" inputMode="tel" autoComplete="tel" />
              {walletChecked && wallet.errors.mpesaPhone && <span className="field-help" role="alert">{wallet.errors.mpesaPhone}</span>}
            </div>
            <div className="field">
              <label htmlFor="referral-code">Referral code (optional)</label>
              <input id="referral-code" value={referralCode} onChange={(e) => setReferralCode(e.target.value)} placeholder="IAN-…" autoComplete="off" />
              {walletChecked && wallet.errors.referralCode && <span className="field-help" role="alert">{wallet.errors.referralCode}</span>}
            </div>
          </div>

          <div className="alert" style={{ marginTop: 16 }} role="note">
            <strong>M-Pesa-ready, not yet live:</strong> the pack, phone and referral fields above are
            validated in your browser, but no STK push is sent from this page. Collecting M-Pesa needs
            Daraja (Safaricom) credentials configured on the backend — until Ian switches that on, top
            up through the panel/admin instead of expecting a prompt here.
            {wallet.proposedReferralBonusCoins > 0 && (
              <> With that referral code the proposed bonus would be {wallet.proposedReferralBonusCoins} coins once referrals go live.</>
            )}
          </div>
          <div className="inline-actions" style={{ marginTop: 14 }}>
            <button type="button" className="btn btn-primary" onClick={() => setWalletChecked(true)}>
              Validate top-up details
            </button>
            <button type="button" className="btn btn-quiet" disabled title="Needs Daraja credentials on the backend">
              Pay with M-Pesa (awaiting Daraja)
            </button>
            <a className="btn btn-quiet" href={BOT_PANEL_URL} target="_blank" rel="noreferrer">
              Wallet in panel <ExternalLink size={14} />
            </a>
          </div>
          {walletChecked && wallet.ok && (
            <div className="alert alert-success" style={{ marginTop: 12 }} aria-live="polite">
              Details look valid: {wallet.pack?.name} pack ({wallet.pack?.coins} coins,{" "}
              {formatKes(wallet.pack?.priceKes ?? 0)}) for {wallet.normalizedPhone}. No payment was
              taken — M-Pesa collection still needs Daraja setup.
            </div>
          )}
        </section>

        <section className="card card-pad" aria-label="Referrals">
          <div className="card-title">
            <div>
              <h2><Gift size={15} /> Referrals</h2>
              <p>Invite friends to host their bots here.</p>
            </div>
            <span className="pill pill-warn">Preview — rewards not active yet</span>
          </div>
          <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
            The plan: when a friend you referred buys their first coin pack, you earn bonus coins worth
            10% of that pack. Referral tracking and payouts are not switched on yet, so the code below is
            a local preview generated from your bot/owner name — it is not registered anywhere yet.
          </p>
          <div className="field">
            <label htmlFor="my-referral">Your preview referral code</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input id="my-referral" value={myReferralCode} readOnly style={{ flex: 1 }} />
              <button type="button" className="btn btn-quiet" onClick={() => void copyReferral()}>
                <Copy size={14} /> {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <span className="field-help">
              Example: a friend buying the {pack?.name ?? "Popular"} pack ({pack?.coins ?? 550} coins)
              would earn you {Math.floor((pack?.coins ?? 550) * 0.1)} bonus coins once referrals go live.
            </span>
          </div>
          <div className="list-row" style={{ marginTop: 10 }}>
            <span style={{ color: "var(--muted)", fontSize: 12 }}>Referred friends</span>
            <strong style={{ fontSize: 12 }}>Not tracked yet</strong>
          </div>
          <div className="list-row">
            <span style={{ color: "var(--muted)", fontSize: 12 }}>Referral coins earned</span>
            <strong style={{ fontSize: 12 }}>Not tracked yet</strong>
          </div>
          <p className="field-help" style={{ marginTop: 12 }}>
            Real account, wallet and referral state will live in the{" "}
            <a href={BOT_PANEL_URL} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
              IanTech Bot Host panel
            </a>{" "}
            once those features are enabled there.
          </p>
        </section>
      </div>
    </>
  );
}
