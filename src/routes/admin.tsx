import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { LockKeyhole, ShieldCheck, UserCog } from "lucide-react";
import { toast } from "sonner";
import { AppShell, useDesk } from "@/components/shell";
import { buttonClass, Field, fieldClass } from "@/components/bits";
import { AdminDesk } from "@/components/admin-desk";
import {
  adminDeskStatus, claimAdmin, getAdmin,
} from "@/lib/cbe.functions";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: AdminPage,
});
type Overview = Extract<Awaited<ReturnType<typeof getAdmin>>, { ok: true }>;
type DeskStatus = Awaited<ReturnType<typeof adminDeskStatus>>;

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
    return (
      <div className="admin-gate-shell">
        <div className="admin-gate-hero">
          <div className="flex items-start justify-between gap-4"><div><p className="eyebrow text-gold">IAN TECH · SCHOOL OFFICE</p><h1 className="mt-2 font-display text-4xl text-white sm:text-5xl">Admin desk</h1><p className="mt-3 max-w-xl text-sm text-white/75">A secure control room for school identity, teacher access, payments, generation defaults and print-ready documents.</p></div><div className="admin-gate-icon"><UserCog className="size-7" aria-hidden="true" /></div></div>
          <div className="mt-7 grid gap-2 text-sm sm:grid-cols-3"><div className="admin-gate-stat"><ShieldCheck className="size-4 text-gold" aria-hidden="true" /><span>Role-protected controls</span></div><div className="admin-gate-stat"><LockKeyhole className="size-4 text-gold" aria-hidden="true" /><span>Separate desk security</span></div><div className="admin-gate-stat"><span className="text-gold">✓</span><span>Teacher-ready exports</span></div></div>
        </div>
        <div className="admin-gate-body">
        {me.profile.role === "admin" ? (
          <>
            <p className="text-sm text-clay">{denied || "Admin data could not be loaded."}</p>
            <button type="button" className={buttonClass("ghost")} onClick={() => void load()}>Reload admin desk</button>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold">Signed in as {me.profile.displayName || me.profile.email || "this account"} · {me.profile.email}</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-ink/80">
              <li>Configure <span className="font-semibold">ADMIN_SETUP_SECRET</span> as exactly 32 random characters in Vercel and redeploy.</li>
              <li>Enter that one-time secret here, then change the desk key on the admin desk.</li>
              <li>The first successful person is the owner and can appoint deputies.</li>
            </ol>
            <div className="grid gap-2 text-sm sm:grid-cols-3">
              <p className="rounded-xl bg-paper p-3"><span className="font-semibold">Owner.</span> Till, price, key and roles.</p>
              <p className="rounded-xl bg-paper p-3"><span className="font-semibold">Deputy.</span> Can check payments.</p>
              <p className="rounded-xl bg-paper p-3"><span className="font-semibold">Teacher.</span> Writes and pays.</p>
            </div>
            {denied ? <p className="text-sm text-ink/70">{denied}</p> : null}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const r = await claimAdmin({ data: { secret: setupSecret } });
                if (!r.ok) toast.error(r.error);
                else {
                  toast.success("This account is now the admin desk.");
                  setSetupSecret("");
                  await refresh();
                  await load();
                  await loadStatus();
                }
                setBusy(false);
              }}
              className="space-y-3"
            >
              <Field label="Admin setup secret (exactly 32 characters)">
                <input className={fieldClass} type="password" value={setupSecret} onChange={(e) => setSetupSecret(e.target.value)} autoComplete="off" minLength={32} maxLength={32} required placeholder="Paste ADMIN_SETUP_SECRET from Vercel" />
                <p className="mt-1 text-xs text-ink/60">{setupSecret.length}/32 characters</p>
              </Field>
              <button type="submit" className={buttonClass("leaf")} disabled={busy || setupSecret.length !== 32}>{busy ? "Checking…" : "Claim admin account"}</button>
            </form>
            <p className="text-xs text-ink/65">This secret is used once. After claim, verify the desk key on the admin desk to unlock tools. Email and password sign-in stays on your teacher account.</p>
          </>
        )}
        </div>
      </div>
    );
  }
  return <AdminDesk data={data} reload={async () => { await load(); await loadStatus(); }} status={status} refreshStatus={loadStatus} />;
}
