import { useMemo, useState } from "react";
import { toast } from "sonner";
import { buttonClass, Field, fieldClass, Panel } from "@/components/bits";
import {
  clearStuckPayments,
  createGrant,
  deleteGrant,
  revokeDeskAccess,
  reviewPayment,
  rotateDeskKey,
  setTeacherRole,
  updateSettings,
  verifyDeskKey,
} from "@/lib/cbe.functions";
import { downloadCsv, stampedFilename, toCsv } from "@/lib/csv";

const money = (n: number) => `KES ${Number(n || 0).toLocaleString("en-KE")}`;
const errorText = (result: { ok: boolean; error?: string }) =>
  result.ok ? "" : result.error || "The desk could not complete that action.";

type DeskData = {
  viewerRole: "admin" | "deputy";
  viewerUserId?: string;
  ownerUserId?: string;
  adminCount?: number;
  viewer?: { displayName?: string; email?: string; phone?: string; schoolName?: string };
  settings: {
    tillNumber: string;
    tillName: string;
    priceKes: number;
    whatsapp: string;
    contactName: string;
    welcome: string;
    freeForAll: boolean;
    paymentMode: "instant" | "approve";
    dailyGenLimit: number;
    schemeColumns: string[];
    defaultLessons: number;
    defaultMinutes: 40 | 80;
    defaultNoteDepth: "full" | "summary";
    defaultQuestionCount: number;
    defaultQuestionTypes: string[];
    headerText: string;
    footerText: string;
    headerDefaultOn: boolean;
    footerDefaultOn: boolean;
    teacherMayEditBranding: boolean;
    teacherMayHideBranding: boolean;
  };
  teachers: {
    userId: string;
    role: string;
    displayName: string;
    email: string;
    phone: string;
    schoolName: string;
    createdAt: string;
  }[];
  grants: { id: number; kind: string; teacherUserId: string; schoolName: string; note: string; createdAt: string }[];
  payments: {
    id: number;
    teacherName: string;
    schoolName: string;
    mpesaCode: string;
    receiptNo: string;
    itemLabel: string;
    packId: string;
    amountKes: number;
    status: string;
    verified: boolean;
    createdAt: string;
  }[];
  paidCount: number;
  pendingCount: number;
  paidTotal: number;
  teacherCount: number;
  documentCount: number;
};

type DeskStatus = {
  verified?: boolean;
  locked?: boolean;
  remainingSeconds?: number;
  unlockInMinutes?: number;
} | null;

export function AdminDesk({
  data,
  reload,
  status,
  refreshStatus,
}: {
  data: DeskData;
  reload: () => Promise<void>;
  status: DeskStatus;
  refreshStatus: () => Promise<void>;
}) {
  const owner = data.viewerRole === "admin";
  const verified = Boolean(status?.verified);
  const locked = Boolean(status?.locked);
  const remainingLabel = status?.remainingSeconds
    ? `${Math.max(1, Math.round(status.remainingSeconds / 60))} min`
    : "—";
  const unlockIn = status?.unlockInMinutes ?? 15;
  const [busy, setBusy] = useState(false);
  const [verifySecret, setVerifySecret] = useState("");
  const [deviceHint, setDeviceHint] = useState("");
  const [teacherQuery, setTeacherQuery] = useState("");
  const [pinCurrent, setPinCurrent] = useState("");
  const [pinNext, setPinNext] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [school, setSchool] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [form, setForm] = useState(data.settings);

  async function mutation(run: () => Promise<{ ok: boolean; error?: string }>, okMsg: string, soft = true) {
    setBusy(true);
    try {
      const r = await run();
      if (!r.ok) toast.error(errorText(r));
      else {
        toast.success(okMsg);
        if (soft) await reload();
      }
      return r;
    } finally {
      setBusy(false);
    }
  }

  const teachers = useMemo(() => {
    const q = teacherQuery.trim().toLowerCase();
    return data.teachers.filter(
      (t) => !q || `${t.displayName} ${t.email} ${t.phone} ${t.schoolName} ${t.role}`.toLowerCase().includes(q),
    );
  }, [data.teachers, teacherQuery]);

  const adminCount = data.adminCount ?? data.teachers.filter((t) => t.role === "admin").length;
  const deputyCount = data.teachers.filter((t) => t.role === "deputy").length;

  return (
    <div className="space-y-4">
      <header>
        <h1 className="font-display text-4xl">Admin desk</h1>
        <p className="mt-1 text-sm text-ink/75">
          {owner ? "Owner controls for this school desk." : "Deputy access for payments and review."}
        </p>
      </header>

      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-card p-1 text-sm font-semibold">
        {["Admin account", "Overview", "Payments", "Teachers and access", "Desk settings", "Desk security"].map((x) => (
          <a key={x} className="shrink-0 rounded-lg px-3 py-2 text-ink/80 hover:bg-paper" href={`#${x.toLowerCase().replaceAll(" ", "-")}`}>
            {x}
          </a>
        ))}
      </nav>

      <div id="admin-account">
        <Panel className="space-y-2">
          <h2 className="font-display text-2xl">Admin account</h2>
          <p className="text-sm text-ink/75">
            Signed in as <span className="font-semibold">{data.viewer?.displayName || data.viewer?.email || "this account"}</span>
            {" · "}{data.viewerRole}
            {data.viewerUserId && data.viewerUserId === data.ownerUserId ? " · desk owner" : ""}
            {" · "}{adminCount} admin account{adminCount === 1 ? "" : "s"} on this school desk.
          </p>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p className="rounded-xl bg-paper px-3 py-2"><span className="font-semibold">Email.</span> {data.viewer?.email || "—"}</p>
            <p className="rounded-xl bg-paper px-3 py-2"><span className="font-semibold">Phone.</span> {data.viewer?.phone || "—"}</p>
            <p className="rounded-xl bg-paper px-3 py-2"><span className="font-semibold">School.</span> {data.viewer?.schoolName || "—"}</p>
            <p className="rounded-xl bg-paper px-3 py-2">
              <span className="font-semibold">Access.</span>{" "}
              {owner ? "Full owner controls after desk key verification." : "Deputy access after desk key verification."}
            </p>
          </div>
          <p className="text-xs text-ink/65">
            Update your name, school and phone on the Profile page. The desk key is separate from your sign-in password.
          </p>
        </Panel>
      </div>

      <div id="desk-security">
        <Panel className="border-clay/50 bg-paper">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl">Desk security</h2>
              <p className="text-sm text-ink/75">
                {verified ? `Verified · access expires in ${remainingLabel}.` : "Not verified · privileged desk controls are locked."}
              </p>
            </div>
            <span className={`rounded-full px-3 py-1 text-sm font-semibold ${verified ? "bg-leaf text-paper" : "bg-clay text-paper"}`}>
              {verified ? "Verified" : "Not verified"}
            </span>
          </div>
          {locked ? (
            <p className="mt-3 rounded-lg border border-clay p-3 text-sm text-clay">
              Too many failed attempts. Try again in about {unlockIn} minute{unlockIn === 1 ? "" : "s"}.
            </p>
          ) : null}
          <form
            className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={async (e) => {
              e.preventDefault();
              await mutation(async () => {
                const r = await verifyDeskKey({ data: { secret: verifySecret, deviceHint } });
                if (r.ok) {
                  setVerifySecret("");
                  setDeviceHint("");
                }
                return r;
              }, "Desk key verified.", false);
              await refreshStatus();
            }}
          >
            <Field label="Desk key">
              <input className={fieldClass} type="password" autoComplete="off" value={verifySecret} onChange={(e) => setVerifySecret(e.target.value)} disabled={locked || busy} />
            </Field>
            <Field label="Device hint (optional)">
              <input className={fieldClass} autoComplete="off" value={deviceHint} onChange={(e) => setDeviceHint(e.target.value)} disabled={locked || busy} placeholder="e.g. Office laptop" />
            </Field>
            <button className={`${buttonClass("leaf")} self-end`} disabled={locked || busy || !verifySecret}>
              {busy ? "Checking…" : "Verify desk key"}
            </button>
          </form>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass("ghost")}
              disabled={busy || !verified}
              onClick={() => void mutation(() => revokeDeskAccess(), "Desk access closed.", false).then(() => refreshStatus())}
            >
              Close desk access
            </button>
          </div>
        </Panel>
      </div>

      <div id="overview" className="grid gap-3 sm:grid-cols-4">
        <Stat label="Paid" value={money(data.paidTotal)} />
        <Stat label="Paid codes" value={data.paidCount.toLocaleString()} />
        <Stat label="Waiting" value={data.pendingCount.toLocaleString()} />
        <Stat label="Documents" value={data.documentCount.toLocaleString()} />
      </div>

      <div id="payments">
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl">Payments</h2>
            <button
              type="button"
              className={buttonClass("ghost")}
              disabled={busy || !verified}
              onClick={() => void mutation(() => clearStuckPayments(), "Stuck payments cleared.")}
            >
              Clear stuck pending
            </button>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <caption className="sr-only">Recent payments and verification actions</caption>
              <thead>
                <tr className="text-ink/70">
                  <th scope="col" className="px-3 py-2">When</th>
                  <th scope="col" className="px-3 py-2">Teacher</th>
                  <th scope="col" className="px-3 py-2">Code</th>
                  <th scope="col" className="px-3 py-2 text-right">Amount</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.length === 0 ? (
                  <tr><td className="px-3 py-3 text-ink/70" colSpan={6}>No transactions yet.</td></tr>
                ) : (
                  data.payments.slice(0, 40).map((p) => (
                    <tr key={p.id} className="border-t border-line bg-card align-top">
                      <td className="px-3 py-2">{p.createdAt}</td>
                      <td className="px-3 py-2">{p.teacherName}<div className="text-xs text-ink/60">{p.schoolName}</div></td>
                      <td className="px-3 py-2 font-semibold">{p.mpesaCode || "—"}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(p.amountKes)}</td>
                      <td className="px-3 py-2">{p.status}{p.verified ? " · verified" : ""}</td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-2">
                          {!p.verified && p.status !== "revoked" ? (
                            <button type="button" className="font-semibold text-leaf" disabled={!verified || busy} onClick={() => void mutation(() => reviewPayment({ data: { id: p.id, status: "paid" } }), "Payment verified.")}>Verify</button>
                          ) : null}
                          {p.status !== "revoked" ? (
                            <button type="button" className="font-semibold text-clay" disabled={!verified || busy} onClick={() => { if (window.confirm(`Revoke payment ${p.mpesaCode || p.id}?`)) void mutation(() => reviewPayment({ data: { id: p.id, status: "revoked" } }), "Payment revoked."); }}>Revoke</button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <div id="teachers-and-access">
        <Panel>
          <h2 className="font-display text-2xl">Teachers and access</h2>
          <p className="text-sm text-ink/70">
            {data.teachers.length} accounts · {adminCount} admin · {deputyCount} deputy · {data.teachers.filter((t) => !t.schoolName.trim()).length} without a school name.
          </p>
          <input className={`${fieldClass} mt-2 max-w-md`} value={teacherQuery} onChange={(e) => setTeacherQuery(e.target.value)} placeholder="Search name, email, phone or school" />
          <ul className="mt-3 space-y-2 text-sm">
            {teachers.map((t) => (
              <li key={t.userId} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${t.userId === data.viewerUserId ? "border-leaf bg-paper" : "border-line bg-card"}`}>
                <span>
                  <span className="font-semibold">{t.displayName || "No name"}</span>
                  {" · "}{t.role}
                  {t.userId === data.ownerUserId ? " · owner" : ""}
                  {t.userId === data.viewerUserId ? " · you" : ""}
                  {" · "}{t.email || "no email"}
                  {" · "}{t.phone || "no phone"}
                  {" · "}{t.schoolName || "no school"}
                </span>
                {owner ? (
                  <select
                    className={fieldClass}
                    value={t.role}
                    disabled={busy || !verified}
                    onChange={(e) => {
                      const next = e.target.value as "admin" | "deputy" | "teacher";
                      if (next === t.role) return;
                      const warning =
                        next === "admin"
                          ? `Make ${t.displayName || t.email || "this account"} an administrator?`
                          : next === "deputy"
                            ? `Make ${t.displayName || t.email || "this account"} a deputy?`
                            : t.role === "admin"
                              ? `Remove admin access from ${t.displayName || t.email || "this account"}?`
                              : `Change ${t.displayName || t.email || "this account"} to teacher?`;
                      if (!window.confirm(warning)) {
                        e.target.value = t.role;
                        return;
                      }
                      void mutation(() => setTeacherRole({ data: { userId: t.userId, role: next } }), "Role updated.");
                    }}
                  >
                    <option value="teacher">Teacher</option>
                    <option value="deputy">Deputy</option>
                    <option value="admin">Admin</option>
                  </select>
                ) : null}
              </li>
            ))}
          </ul>
          {owner ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass("ghost")}
                onClick={() => {
                  downloadCsv(
                    stampedFilename("teachers"),
                    toCsv(
                      ["Name", "Role", "Email", "Phone", "School", "Joined"],
                      data.teachers.map((t) => [t.displayName, t.role, t.email, t.phone, t.schoolName, t.createdAt]),
                    ),
                  );
                  toast.success(`${data.teachers.length} teacher(s) exported.`);
                }}
              >
                Export teachers (CSV)
              </button>
            </div>
          ) : null}
        </Panel>
      </div>

      {owner ? (
        <Panel className="space-y-3">
          <h2 className="font-display text-2xl">Free access grants</h2>
          <div className="flex flex-wrap gap-2">
            <input className={`${fieldClass} max-w-xs`} value={school} onChange={(e) => setSchool(e.target.value)} placeholder="School name" />
            <button type="button" className={buttonClass("ink")} disabled={busy || !verified} onClick={() => void mutation(() => createGrant({ data: { kind: "school", schoolName: school, note: "" } }), "School granted.")}>Grant this school</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <select className={`${fieldClass} max-w-xs`} value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              <option value="">Choose a teacher</option>
              {data.teachers.filter((t) => t.role !== "admin").map((t) => (
                <option key={t.userId} value={t.userId}>{t.displayName || t.email} · {t.schoolName || "no school"}</option>
              ))}
            </select>
            <button type="button" className={buttonClass("ghost")} disabled={busy || !verified || !teacherId} onClick={() => void mutation(() => createGrant({ data: { kind: "teacher", teacherUserId: teacherId, note: "" } }), "Teacher granted.")}>Grant this teacher</button>
          </div>
          <ul className="space-y-2 text-sm">
            {data.grants.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2">
                <span>{g.kind === "school" ? `School: ${g.schoolName}` : `Teacher: ${data.teachers.find((t) => t.userId === g.teacherUserId)?.displayName || g.teacherUserId}`} · {g.createdAt}</span>
                <button type="button" className="font-semibold text-clay" disabled={busy || !verified} onClick={() => { if (window.confirm("Remove this free-access grant?")) void mutation(() => deleteGrant({ data: g.id }), "Grant removed."); }}>Remove</button>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {owner ? (
        <div id="desk-settings">
          <Panel className="space-y-3">
            <h2 className="font-display text-2xl">Desk settings</h2>
            <p className="text-sm text-ink/70">This is the control room for payment rules, generation defaults, printed identity and teacher-facing quality. Secrets stay in deployment configuration, not in these public fields.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Till number"><input className={fieldClass} value={form.tillNumber} onChange={(e) => setForm({ ...form, tillNumber: e.target.value })} /></Field>
              <Field label="Till name"><input className={fieldClass} value={form.tillName} onChange={(e) => setForm({ ...form, tillName: e.target.value })} /></Field>
              <Field label="Price (KES)"><input className={fieldClass} type="number" value={form.priceKes} onChange={(e) => setForm({ ...form, priceKes: Number(e.target.value) || 0 })} /></Field>
              <Field label="WhatsApp"><input className={fieldClass} value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} /></Field>
              <Field label="Contact name"><input className={fieldClass} value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} /></Field>
              <Field label="Daily generation limit"><input className={fieldClass} type="number" value={form.dailyGenLimit} onChange={(e) => setForm({ ...form, dailyGenLimit: Number(e.target.value) || 0 })} /></Field>
              <Field label="Default lessons per week"><input className={fieldClass} type="number" min={1} max={6} value={form.defaultLessons} onChange={(e) => setForm({ ...form, defaultLessons: Number(e.target.value) || 1 })} /></Field>
              <Field label="Default lesson length"><select className={fieldClass} value={form.defaultMinutes} onChange={(e) => setForm({ ...form, defaultMinutes: Number(e.target.value) === 80 ? 80 : 40 })}><option value={40}>40 minutes</option><option value={80}>80 minutes</option></select></Field>
              <Field label="Default notes depth"><select className={fieldClass} value={form.defaultNoteDepth} onChange={(e) => setForm({ ...form, defaultNoteDepth: e.target.value === "summary" ? "summary" : "full" })}><option value="full">Full teaching notes</option><option value="summary">Short summary</option></select></Field>
              <Field label="Default revision questions"><input className={fieldClass} type="number" min={10} max={80} value={form.defaultQuestionCount} onChange={(e) => setForm({ ...form, defaultQuestionCount: Number(e.target.value) || 10 })} /></Field>
            </div>
            <Field label="Welcome note"><textarea className={fieldClass} rows={3} value={form.welcome} onChange={(e) => setForm({ ...form, welcome: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Printed header"><input className={fieldClass} value={form.headerText} onChange={(e) => setForm({ ...form, headerText: e.target.value })} placeholder="School · subject · term" /></Field><Field label="Printed footer"><input className={fieldClass} value={form.footerText} onChange={(e) => setForm({ ...form, footerText: e.target.value })} placeholder="Teacher-reviewed · contact" /></Field></div>
            <div className="grid gap-2 text-sm sm:grid-cols-2"><label className="flex items-center gap-2"><input type="checkbox" checked={form.freeForAll} onChange={(e) => setForm({ ...form, freeForAll: e.target.checked })} /> Free for all teachers</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.headerDefaultOn} onChange={(e) => setForm({ ...form, headerDefaultOn: e.target.checked })} /> Print header by default</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.footerDefaultOn} onChange={(e) => setForm({ ...form, footerDefaultOn: e.target.checked })} /> Print footer by default</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.teacherMayEditBranding} onChange={(e) => setForm({ ...form, teacherMayEditBranding: e.target.checked })} /> Allow teacher branding edits</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.teacherMayHideBranding} onChange={(e) => setForm({ ...form, teacherMayHideBranding: e.target.checked })} /> Allow teacher branding removal</label></div>
            <button type="button" className={buttonClass("leaf")} disabled={busy || !verified} onClick={() => void mutation(() => updateSettings({ data: { ...data.settings, ...form } as any }), "Settings saved.")}>Save desk settings</button>
          </Panel>
        </div>
      ) : null}

      {owner ? (
        <Panel className="space-y-3">
          <h2 className="font-display text-2xl">Change desk key</h2>
          <p className="text-sm text-ink/75">10 to 64 characters, mix letters and numbers. This is not your sign-in password.</p>
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (pinNext !== pinConfirm) {
                toast.error("New desk keys do not match.");
                return;
              }
              void mutation(() => rotateDeskKey({ data: { current: pinCurrent, next: pinNext } }), "Desk key updated.").then((r) => {
                if (r.ok) {
                  setPinCurrent("");
                  setPinNext("");
                  setPinConfirm("");
                }
              });
            }}
          >
            <Field label="Current desk key"><input className={fieldClass} type="password" value={pinCurrent} onChange={(e) => setPinCurrent(e.target.value)} autoComplete="off" /></Field>
            <Field label="New desk key"><input className={fieldClass} type="password" value={pinNext} onChange={(e) => setPinNext(e.target.value)} autoComplete="off" /></Field>
            <Field label="Confirm new key"><input className={fieldClass} type="password" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value)} autoComplete="off" /></Field>
            <button type="submit" className={`${buttonClass("leaf")} sm:col-span-3`} disabled={busy || !verified}>Update desk key</button>
          </form>
        </Panel>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Panel>
      <p className="text-sm text-ink/70">{label}</p>
      <p className="font-display text-2xl tabular-nums">{value}</p>
    </Panel>
  );
}
