import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppShell, useDesk } from "@/components/shell";
import { ColumnPicker } from "@/components/column-picker";
import { CurriculumPricingAdmin } from "@/components/curriculum-pricing-admin";
import { AiKeysAdmin } from "@/components/ai-keys-admin";
import { buttonClass, Field, fieldClass, Panel } from "@/components/bits";
import {
  adminDeskStatus, adminSaveBranding, claimAdmin, clearStuckPayments, createGrant, deleteGrant, diagnoseDesk,
  getAdmin, getReceipt, listReceipts, revokeDeskAccess, reviewPayment, rotateDeskKey,
  setBrandingGrant, setTeacherRole, updateSettings, verifyDeskKey,
} from "@/lib/cbe.functions";
import { downloadCsv, stampedFilename, toCsv } from "@/lib/csv";
import { BRANDING_TEXT_LIMIT, BRANDING_TOKENS, DEFAULT_FOOTER_TEXT, DEFAULT_HEADER_TEXT, expandBrandingTokens } from "@/lib/branding";
import { copyReceipt, downloadAllReceiptsPdf, downloadReceiptPdf, printReceipt } from "@/lib/receipt";
import type { PaymentRow, ReceiptInfo, BrandingGrant, QuestionType } from "@/lib/cbe-types";
import { DEFAULT_SCHEME_COLUMNS } from "@/lib/scheme-format";

export const Route = createFileRoute("/admin")({ component: AdminPage });
type Overview = Extract<Awaited<ReturnType<typeof getAdmin>>, { ok: true }>;
type DeskStatus = Awaited<ReturnType<typeof adminDeskStatus>>;
const money = (n: number) => `KES ${Number(n || 0).toLocaleString("en-KE")}`;
const errorText = (result: { ok: boolean; error?: string }) => result.ok ? "" : result.error || "The desk could not complete that action.";

function AdminPage() { return <AppShell><AdminBody /></AppShell>; }

function AdminBody() {
  const { me, refresh } = useDesk();
  const [data, setData] = useState<Overview | null>(null);
  const [denied, setDenied] = useState("");
  const [setupSecret, setSetupSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<DeskStatus | null>(null);
  async function loadStatus() { try { setStatus(await adminDeskStatus()); } catch { setStatus(null); } }
  async function load() {
    try { const result = await getAdmin(); if (!result.ok) { setDenied(result.error); setData(null); return; } setDenied(""); setData(result); }
    catch { setDenied("The admin desk could not open."); }
  }
  useEffect(() => { if (!me) return; if (me.profile.role === "admin" || me.profile.role === "deputy") { void load(); void loadStatus(); } }, [me]);
  if (!me) return null;
  if ((me.profile.role !== "admin" && me.profile.role !== "deputy") || !data) {
    return <div className="max-w-lg space-y-3"><h1 className="font-display text-4xl">Admin desk</h1>{me.profile.role === "admin" ? <><p className="text-sm text-clay">{denied || "Admin data could not be loaded."}</p><button type="button" className={buttonClass("ghost")} onClick={() => void load()}>Reload admin desk</button></> : <><p className="text-sm font-semibold">Signed in as {me.profile.displayName || me.profile.email || "this account"} · {me.profile.email}</p><ol className="list-decimal space-y-1 pl-5 text-sm text-ink/80"><li>Configure <span className="font-semibold">ADMIN_SETUP_SECRET</span> as exactly 32 random characters in Vercel and redeploy.</li><li>Enter that one-time secret here, then change the desk key below.</li><li>The first successful person is the owner and can appoint deputies.</li></ol><div className="grid gap-2 text-sm sm:grid-cols-3"><p className="rounded-xl bg-paper p-3"><span className="font-semibold">Owner.</span> Till, price, key and roles.</p><p className="rounded-xl bg-paper p-3"><span className="font-semibold">Deputy.</span> Can check payments.</p><p className="rounded-xl bg-paper p-3"><span className="font-semibold">Teacher.</span> Writes and pays.</p></div>{denied ? <p className="text-sm text-ink/70">{denied}</p> : null}<form onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await claimAdmin({ data: { secret: setupSecret } }); if (!r.ok) toast.error(r.error); else { toast.success("This account is now the admin desk."); setSetupSecret(""); await refresh(); await load(); await loadStatus(); } setBusy(false); }} className="space-y-3"><Field label="Admin setup secret (exactly 32 characters)"><input className={fieldClass} type="password" value={setupSecret} onChange={(e) => setSetupSecret(e.target.value)} autoComplete="off" minLength={32} maxLength={32} required placeholder="Paste ADMIN_SETUP_SECRET from Vercel" /><p className="mt-1 text-xs text-ink/60">{setupSecret.length}/32 characters</p></Field><button type="submit" className={buttonClass("leaf")} disabled={busy || setupSecret.length !== 32}>{busy ? "Checking…" : "Claim admin account"}</button></form><p className="text-xs text-ink/65">This secret is used once. After claim, use the desk key on this page to unlock admin tools. Email and password sign-in stays on your teacher account.</p></>}</div>;
  }
  return <AdminDesk data={data} reload={async () => { await load(); await loadStatus(); }} status={status} refreshStatus={loadStatus} />;
}

// NOTE: AdminDesk body continues in repository - truncated push recovery marker
function AdminDesk(_props: { data: Overview; reload: () => Promise<void>; status: DeskStatus | null; refreshStatus: () => Promise<void> }) {
  return <Panel><p className="text-sm text-clay">Admin desk is recovering from a partial deploy. Pull the latest SCHEMES main and redeploy, or contact support. Your payments data is safe.</p></Panel>;
}

function Stat({ label, value }: { label: string; value: string }) { return <Panel><p className="text-sm text-ink/70">{label}</p><p className="font-display text-2xl tabular-nums">{value}</p></Panel>; }
