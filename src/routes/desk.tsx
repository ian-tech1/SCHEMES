import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CheckCircle2, CloudDownload, Download, Palette } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppShell, useDesk } from "@/components/shell";
import { buttonClass, Panel } from "@/components/bits";
import { getProgressSummary, listDocuments } from "@/lib/cbe.functions";
import type { DocMeta, ProgressSummary } from "@/lib/cbe-types";
import { waLink } from "@/lib/contact";
import { listCalendarEvents } from "@/lib/cbe.functions";
import type { CalendarEvent } from "@/lib/cbe-types";
import { applyBackground, readBackground, type DeskBackground } from "@/lib/theme";

export const Route = createFileRoute("/desk")({
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: DeskPage,
});

function DeskPage() {
  return (
    <AppShell>
      <DeskBody />
    </AppShell>
  );
}

const QUICK_TABS = [
  ["/generate", "New scheme", "Build a week-by-week CBE plan."],
  ["/create", "Create resource", "Write notes, lessons or papers."],
  ["/library", "My library", "Open, search and download files."],
  ["/curriculum", "Curriculum", "Browse grades, strands and topics."],
  ["/marks", "Marks", "Track class progress and results."],
  ["/calendar", "Calendar", "Keep terms, dates and tasks visible."],
  ["/past-papers", "KNEC past papers", "Practice papers and official KNEC links."],
  ["/updates", "Updates", "See what is new in Schemes."],
  ["/muse-notes", "Ask Muse free", "Queue notes; Muse returns them here."], ["/toolkit", "Teacher toolkit", "32 documents, 50 inserts, answers and official links."],
] as const;

function documentTime(doc: DocMeta) {
  const value = Date.parse(doc.createdAt.replace(" ", "T"));
  return Number.isNaN(value) ? 0 : value;
}
function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function BackgroundPicker() {
  const [background, setBackground] = useState<DeskBackground>("original");
  useEffect(() => setBackground(readBackground()), []);
  const choices: [DeskBackground, string][] = [
    ["original", "Original"],
    ["mint", "Leaf"],
    ["sunrise", "Gold"],
    ["night", "Night"],
  ];
  function downloadBackground() {
    const palettes: Record<DeskBackground, [string, string, string]> = {
      original: ["#f4efe4", "#d8c8a8", "#1f6b45"],
      mint: ["#e8f5ed", "#a5d6b6", "#1f6b45"],
      sunrise: ["#fff0d2", "#e2b957", "#a94731"],
      night: ["#10171d", "#244b59", "#57b98a"],
    };
    const [base, glow, accent] = palettes[background];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${base}"/><stop offset="1" stop-color="${glow}"/></linearGradient><radialGradient id="r"><stop stop-color="${accent}" stop-opacity=".23"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs><rect width="1920" height="1080" fill="url(#g)"/><circle cx="230" cy="120" r="620" fill="url(#r)"/><circle cx="1650" cy="940" r="560" fill="url(#r)"/><g fill="none" stroke="${accent}" stroke-opacity=".12"><circle cx="1510" cy="220" r="130"/><circle cx="1510" cy="220" r="185"/><path d="M0 850 Q540 620 1020 870 T1920 790" stroke-width="3"/></g></svg>`;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `ian-tech-${background}-background.svg`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="relative z-10 rounded-2xl border border-white/20 bg-white/10 p-3 backdrop-blur-sm">
      <div className="flex items-center gap-2 text-sm font-semibold text-white"><Palette className="size-4 text-gold" aria-hidden="true" /> Desk background</div>
      <p className="mt-1 text-xs text-white/75">Choose a look or save it as a wallpaper.</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {choices.map(([value, label]) => (
          <button key={value} type="button" onClick={() => { applyBackground(value); setBackground(value); }} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${background === value ? "bg-gold text-ink" : "border border-white/25 text-white hover:bg-white/10"}`} aria-pressed={background === value}><span className={`background-swatch background-swatch-${value}`} aria-hidden="true" />{label}</button>
        ))}
      </div>
      <button type="button" onClick={downloadBackground} className="mt-2 inline-flex min-h-9 items-center gap-2 rounded-lg border border-white/30 px-3 text-xs font-semibold text-white hover:bg-white/10"><Download className="size-3.5" aria-hidden="true" /> Download background</button>
    </div>
  );
}

function QuickTab({ to, title, description }: { to: string; title: string; description: string }) {
  const props = to === "/generate" ? { to, search: { from: "" } } : { to };   if (to.startsWith("https://")) return <a href={to} target="_blank" rel="noreferrer" className="desk-quick-card group flex flex-col justify-between"><span><span className="font-display text-xl">{title}</span><span className="mt-1 block text-sm opacity-80">{description}</span></span><span className="mt-4 text-sm font-semibold">Open Muse free</span></a>;
  return <Link {...props} className="desk-quick-card group flex flex-col justify-between"><span><span className="font-display text-xl">{title}</span><span className="mt-1 block text-sm text-ink/70">{description}</span></span><span className="mt-3 flex items-center gap-1 text-sm font-semibold text-leaf">Open <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" /></span></Link>;
}

function DeskBody() {
  const { me } = useDesk();
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [calendar, setCalendar] = useState<CalendarEvent[]>([]);
  const [progress, setProgress] = useState<ProgressSummary[]>([]);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState("");
  const refreshDashboard = useCallback(async () => {
    setDashboardLoading(true);
    setDashboardError("");
    const [documents, events, summary] = await Promise.allSettled([listDocuments(), listCalendarEvents(), getProgressSummary()]);
    const errors: string[] = [];
    if (documents.status === "fulfilled") setDocs(documents.value); else errors.push("Library");
    if (events.status === "fulfilled") setCalendar(events.value); else errors.push("calendar");
    if (summary.status === "fulfilled") setProgress(summary.value); else errors.push("teaching progress");
    setDashboardError(errors.length ? `${errors.join(", ")} could not be refreshed.` : "");
    setDashboardLoading(false);
  }, []);
  useEffect(() => {
    void refreshDashboard();
  }, [refreshDashboard]);
  const recentDocs = useMemo(() => [...docs].sort((a, b) => documentTime(b) - documentTime(a)), [docs]);
  const upcomingEvents = useMemo(() => calendar.filter((event) => !event.completed && event.endsOn >= localDateKey()).sort((a, b) => a.startsOn.localeCompare(b.startsOn)).slice(0, 3), [calendar]);
  if (!me) return null;
  const incomplete =
    me.profile.schoolName.length < 2 || me.profile.phone.replace(/\D/g, "").length < 9;
  const chat = waLink(me.settings.whatsapp);

  return (
    <div className="space-y-5">
      {dashboardLoading ? <p role="status" className="text-sm text-ink/70">Refreshing your dashboard…</p> : null}
      {dashboardError ? <Panel className="flex flex-wrap items-center justify-between gap-3 border-clay"><p role="alert" className="text-sm text-clay">{dashboardError} Any previously loaded results are kept.</p><button type="button" className={buttonClass("ghost")} onClick={() => void refreshDashboard()}>Try again</button></Panel> : null}
      <section className="desk-hero grid gap-6 p-5 sm:p-7 lg:grid-cols-[1fr_auto] lg:items-end">
        <div className="relative z-10">
          <p className="eyebrow text-gold">IAN TECH · SCHOOL WORKSPACE</p>
          <h1 className="mt-2 max-w-3xl font-display text-4xl leading-tight sm:text-5xl">
            {me.profile.displayName
              ? `${me.profile.displayName.split(" ")[0]}, your desk is ready.`
              : "Your desk is ready."}
          </h1>
          <p className="mt-3 max-w-2xl text-white/80">{me.settings.welcome}</p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold text-white/80">
            <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5"><CheckCircle2 className="mr-1 inline size-3.5 text-gold" aria-hidden="true" />Teacher-ready tools</span>
            <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5">{me.profile.schoolName || "School profile pending"}</span>
          </div>
        </div>
        <BackgroundPicker />
      </section>

      <section aria-labelledby="quick-tabs-heading">
        <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="eyebrow text-leaf">TEACHER PORTAL</p><h2 id="quick-tabs-heading" className="font-display text-2xl">Everything important, one tap away</h2></div><Link to="/updates" className="text-sm font-semibold text-leaf">See updates →</Link></div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{QUICK_TABS.map(([to, title, description]) => <QuickTab key={to} to={to} title={title} description={description} />)}</div>
      </section>

      {incomplete ? (
        <Panel>
          <p className="font-semibold">Add your school and phone</p>
          <p className="mt-1 text-sm text-ink/75">
            They print on every cover. You can write schemes after that.
          </p>
          <Link to="/profile" className={`${buttonClass("leaf")} mt-3`}>
            Complete profile
          </Link>
        </Panel>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          to="/generate"
          search={{ from: "" }}
          className="rounded-2xl border border-line bg-card p-4"
        >
          <p className="font-display text-xl">New scheme</p>
          <p className="mt-1 text-sm text-ink/70">One strand, then its sub-strands.</p>
        </Link>
        <Link to="/create" className="rounded-2xl border border-line bg-card p-4">
          <p className="font-display text-xl">Notes or exam</p>
          <p className="mt-1 text-sm text-ink/70">Teaching notes, revision, or a paper.</p>
        </Link>
        <Link to="/past-papers" className="rounded-2xl border border-line bg-card p-4">
          <p className="font-display text-xl">Practice papers</p>
          <p className="mt-1 text-sm text-ink/70">AI practice only — a year is a style reference, not an official paper.</p>
        </Link>
        <Link to="/updates" className="rounded-2xl border border-line bg-card p-4">
          <p className="font-display text-xl">Updates</p>
          <p className="mt-1 text-sm text-ink/70">Term dates, band and week tools.</p>
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Panel>
          <p className="text-sm text-ink/70">Downloads</p>
          <p className="font-display text-3xl">
            {me.downloadsFree
              ? "Free"
              : me.settings.priceKes === 0
                ? "Free baseline"
                : `From KES ${me.settings.priceKes}`}
          </p>
          <p className="text-sm text-ink/70">
            {me.downloadsFree
              ? "Your account or school does not pay the till."
              : me.settings.tillNumber
                ? `Till ${me.settings.tillNumber} · ${me.settings.tillName}`
                : "The till is not set yet."}
          </p>
        </Panel>
        <Panel>
          <p className="text-sm text-ink/70">Writings today</p>
          <p className="font-display text-3xl">
            {me.generatedToday}
            <span className="text-lg text-ink/50">
              {" "}
              / {me.profile.role === "teacher" ? me.dailyLimit : "∞"}
            </span>
          </p>
          <p className="text-sm text-ink/70">
            Schemes, lessons, notes and papers share this count.
          </p>
        </Panel>
        <Panel>
          <p className="text-sm text-ink/70">Saved files</p>
          <p className="font-display text-3xl">{dashboardLoading && docs.length === 0 ? "—" : docs.length}</p>
          <p className="text-sm text-ink/70">{me.profile.schoolName || "School not set yet"}</p>
          <p className="text-sm text-ink/70">
            {dashboardLoading && docs.length === 0 ? "Library loading" : `${docs.filter((doc) => !doc.unlocked).length} still need payment`}
          </p>
        </Panel>
      </div>

      <section className="desk-download-panel grid gap-4 p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:p-5">
        <div><p className="eyebrow text-gold">DOWNLOAD CENTRE</p><h2 className="mt-1 font-display text-2xl">Your files are ready for the classroom</h2><p className="mt-1 text-sm text-ink/75">Open the library to download PDF and Word copies, continue a saved draft, or find files waiting for payment.</p></div>
        <Link to="/library" className={buttonClass("ink")}><CloudDownload className="size-4" aria-hidden="true" /> Open downloads</Link>
      </section>

      <div className="flex flex-wrap gap-2">
        <Link to="/generate" search={{ from: "" }} className={buttonClass("leaf")}>
          Write a scheme
        </Link>
        {recentDocs[0] ? (
          <Link
            to="/library/$id"
            params={{ id: String(recentDocs[0].id) }}
            className={buttonClass("ink")}
          >
            Continue last file
          </Link>
        ) : null}
        <Link to="/library" className={buttonClass("ghost")}>
          Open library
        </Link>
        <a className={buttonClass("ink")} href={chat} target="_blank" rel="noreferrer">
          WhatsApp {me.settings.contactName}
        </a>
      </div>

      <DeskDashboard docs={docs} progress={progress} />

      {(() => {
        const notesPacks = new Set(
          docs.filter((doc) => doc.kind === "notes").map((doc) => doc.packId),
        );
        const missing = docs
          .filter((doc) => doc.kind === "scheme" && !notesPacks.has(doc.packId))
          .slice(0, 4);
        if (!missing.length) return null;
        return (
          <Panel>
            <h2 className="font-display text-2xl">Schemes with no notes yet</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {missing.map((doc) => (
                <li key={doc.id}>
                  <Link
                    to="/library/$id"
                    params={{ id: String(doc.id) }}
                    className="font-semibold text-leaf"
                  >
                    {doc.title}
                  </Link>
                  <span className="text-ink/70"> · open it and tap Notes</span>
                </li>
              ))}
            </ul>
          </Panel>
        );
      })()}

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-leaf">School year</p>
            <h2 className="font-display text-2xl">Next important dates</h2>
          </div>
          <Link to="/calendar" className="text-sm font-semibold text-leaf">
            Manage calendar →
          </Link>
        </div>
        {upcomingEvents.length ? (
          <ul className="mt-3 grid gap-2 sm:grid-cols-3">
            {upcomingEvents.map((event) => (
                <li key={event.id} className="rounded-xl bg-paper px-3 py-3">
                  <p className="font-semibold">{event.title}</p>
                  <p className="text-sm text-ink/70">
                    {event.startsOn === event.endsOn
                      ? event.startsOn
                      : `${event.startsOn} – ${event.endsOn}`}
                  </p>
                </li>
              ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink/70">
            No dates added yet. Add Term 1 and the half-term break to keep the year visible.
          </p>
        )}
      </Panel>

      <section>
        <h2 className="font-display text-2xl">Recent</h2>
        {docs.length === 0 ? (
          <p className="mt-2 text-sm text-ink/70">
            Nothing saved yet. The first scheme will sit here.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {recentDocs.slice(0, 5).map((doc) => (
              <li key={doc.id}>
                <Link
                  to="/library/$id"
                  params={{ id: String(doc.id) }}
                  className="block rounded-xl border border-line bg-card px-4 py-3 hover:border-leaf"
                >
                  <p className="font-semibold">{doc.title}</p>
                  <p className="text-sm text-ink/70">
                    {doc.kind} · {doc.createdAt} · {doc.unlocked ? "Unlocked" : "Download locked"}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  scheme: "Schemes",
  lesson: "Lesson plans",
  notes: "Notes",
  revision: "Papers",
};

/** Last eight weeks of writing, plus how much of the scheme has been taught. */
function DeskDashboard({ docs, progress }: { docs: DocMeta[]; progress: ProgressSummary[] }) {
  const weeks = useMemo(() => {
    const buckets: { label: string; files: number }[] = [];
    const now = new Date();
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    monday.setHours(0, 0, 0, 0);
    for (let i = 7; i >= 0; i -= 1) {
      const start = new Date(monday);
      start.setDate(monday.getDate() - i * 7);
      const end = new Date(start);
      end.setDate(start.getDate() + 7);
      const files = docs.filter((doc) => {
        const at = Date.parse(doc.createdAt.replace(" ", "T"));
        return !Number.isNaN(at) && at >= start.getTime() && at < end.getTime();
      }).length;
      buckets.push({ label: `${start.getDate()}/${start.getMonth() + 1}`, files });
    }
    return buckets;
  }, [docs]);

  const byKind = useMemo(() => {
    const tally: Record<string, number> = {};
    for (const doc of docs) tally[doc.kind] = (tally[doc.kind] ?? 0) + 1;
    return Object.entries(tally).sort((a, b) => b[1] - a[1]);
  }, [docs]);

  const taught = progress.reduce((sum, row) => sum + row.taught, 0);
  const lessons = progress.reduce((sum, row) => sum + row.total, 0);
  const percent = lessons ? Math.round((taught / lessons) * 100) : 0;
  const starred = docs.filter((doc) => doc.favorite).length;
  const thisWeek = weeks[weeks.length - 1]?.files ?? 0;

  return (
    <section className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-leaf">Last eight weeks</p>
            <h2 className="font-display text-2xl">Files written</h2>
          </div>
          <p className="text-sm text-ink/70">
            {thisWeek} this week · {starred} starred
          </p>
        </div>
        <div className="mt-3 h-40 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weeks} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgba(120,120,120,0.2)"
                vertical={false}
              />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="currentColor" />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="currentColor" />
              <Tooltip
                formatter={(value) => [`${value} file(s)`, "Written"]}
                labelFormatter={(label) => `Week of ${label}`}
                contentStyle={{
                  borderRadius: 12,
                  border: "1px solid rgba(120,120,0,0.3)",
                  background: "var(--color-card)",
                  color: "var(--color-ink)",
                }}
              />
              <Bar dataKey="files" fill="#2f8a5e" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <Panel>
        <p className="text-sm font-semibold text-leaf">Teaching tracker</p>
        <h2 className="font-display text-2xl">What you have covered</h2>
        {lessons ? (
          <>
            <p className="mt-2 font-display text-3xl">
              {taught}
              <span className="text-lg text-ink/50"> / {lessons} lessons</span>
            </p>
            <div
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-ink/10"
              aria-hidden="true"
            >
              <div className="h-full rounded-full bg-leaf" style={{ width: `${percent}%` }} />
            </div>
            <p className="mt-1 text-sm text-ink/70">
              {percent}% of your schemes marked as taught. Ticks save to your account.
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm text-ink/70">
            Open a scheme and tick the lessons as you teach them — the count follows you to any
            device.
          </p>
        )}
        <ul className="mt-3 space-y-1 text-sm">
          {byKind.map(([kind, count]) => (
            <li key={kind} className="flex items-center justify-between gap-2">
              <span>{KIND_LABEL[kind] ?? kind}</span>
              <span className="font-semibold">{count}</span>
            </li>
          ))}
          {byKind.length === 0 ? <li className="text-ink/70">No files yet.</li> : null}
        </ul>
      </Panel>
    </section>
  );
}
