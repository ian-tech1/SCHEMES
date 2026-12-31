import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/shell";
import { Panel, fieldClass } from "@/components/bits";

export const Route = createFileRoute("/updates")({
  head: () => ({
    meta: [
      { title: "Updates · IANTECH SCHEMES" },
      { name: "description", content: "Read the latest IAN TECH SCHEMES updates, Kenya CBE planning notes, term dates and teacher workflow improvements." },
    ],
    links: [{ rel: "canonical", href: "https://schemes.iantech1.eu.cc/updates" }],
  }),
  component: UpdatesPage,
});

const UPDATES = [
  "Local AI loads in the browser only, so Vercel builds stay light.",
  "Transformers.js and WebLLM are not bundled into the server runtime.",
  "Practice papers now have a year, from 2019 to 2026.",
  "Grade 9 Mathematics for 2025 and 2026 uses the KJSEA layout: 20 multiple choice, then 20 structured items in five tasks.",
  "Manus AI is the preferred hosted writer; other tested provider keys can be used as backups.",
  "Notes follow teaching-notes order: strand, sub-strand, meaning, importance, steps, worked examples, exercise.",
  "Email and password login is the confirmed path. Google sign-in remains available when configured.",
  "The paper front matter now has name, school, index number, tables and a calculator line.",
  "A rejected model no longer stops the next AI key.",
  "The site generator remains the backup when every key fails.",
  "Library still has search, folders, favourites, duplicates and saved filters.",
  "Desk search is Ctrl+K or the Search button.",
];

const TERM_DATES = [
  { term: "Term 1 2027", dates: "4 January – 9 April", note: "About 14 teaching weeks; senior schools close 2 April." },
  { term: "Term 2 2027", dates: "3 May – 30 July", note: "Confirm the county opening circular before you print." },
  { term: "Term 3 2027", dates: "30 August – 5 November", note: "KPSEA and KJSEA sit 1 – 5 November in this term." },
];

function bandFor(score: number) {
  if (score >= 80) return "Exceeds Expectations";
  if (score >= 60) return "Meets Expectations";
  if (score >= 40) return "Approaches Expectations";
  return "Below Expectations";
}

function UpdatesPage() {
  return <AppShell><UpdatesBody /></AppShell>;
}

function UpdatesBody() {
  const [weeks, setWeeks] = useState(12);
  const [lessons, setLessons] = useState(5);
  const [score, setScore] = useState(72);
  const [learners, setLearners] = useState(40);
  const [boys, setBoys] = useState(18);
  const slots = weeks * lessons;
  const girls = Math.max(0, learners - boys);
  const band = useMemo(() => bandFor(score), [score]);

  return (
    <div className="space-y-4">
      <header>
        <h1 className="font-display text-4xl">Updates</h1>
        <p className="mt-2 max-w-3xl text-ink/75">Working changes on this site. Each item is already in the desk, not a name on a list.</p>
        <p className="mt-2 text-sm font-semibold text-leaf">Current working build · changes listed below are the update marker.</p>
        <p className="mt-1 max-w-3xl text-sm text-ink/70">Teacher-reviewed before teaching or printing; this site is not official KICD or KNEC material.</p>
      </header>
      <Panel>
        <h2 className="font-display text-2xl">What is new</h2>
        <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {UPDATES.map((item) => <li key={item} className="rounded-lg bg-paper px-3 py-2">{item}</li>)}
        </ul>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-2">
        <Panel>
          <h2 className="font-display text-2xl">2027 term guide</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {TERM_DATES.map((item) => (
              <li key={item.term} className="rounded-lg bg-paper px-3 py-2">
                <p className="font-semibold">{item.term}</p>
                <p>{item.dates}</p>
                <p className="text-ink/70">{item.note}</p>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel>
          <h2 className="font-display text-2xl">Scheme week calculator</h2>
          <label className="mt-3 block text-sm font-semibold">Weeks
            <input className={`${fieldClass} mt-1`} type="number" min={1} max={20} step={1} value={weeks} onChange={(event) => setWeeks(Math.min(20, Math.max(1, Math.floor(Number(event.target.value) || 1))))} />
          </label>
          <label className="mt-3 block text-sm font-semibold">Lessons a week
            <input className={`${fieldClass} mt-1`} type="number" min={1} max={12} step={1} value={lessons} onChange={(event) => setLessons(Math.min(12, Math.max(1, Math.floor(Number(event.target.value) || 1))))} />
          </label>
          <p className="mt-3 text-sm">This scheme has <strong>{slots}</strong> lesson rows. Tick no more subtopics than that.</p>
        </Panel>
        <Panel>
          <h2 className="font-display text-2xl">CBC band</h2>
          <label className="mt-3 block text-sm font-semibold">Score out of 100
            <input className={`${fieldClass} mt-1`} type="number" min={0} max={100} step={1} value={score} onChange={(event) => setScore(Math.min(100, Math.max(0, Math.round(Number(event.target.value) || 0))))} />
          </label>
          <p className="mt-3 text-sm">School reporting band: <strong>{band}</strong>. This is not a KNEC grade.</p>
        </Panel>
        <Panel>
          <h2 className="font-display text-2xl">Class split</h2>
          <label className="mt-3 block text-sm font-semibold">Learners
            <input className={`${fieldClass} mt-1`} type="number" min={0} max={120} step={1} value={learners} onChange={(event) => { const next = Math.min(120, Math.max(0, Math.floor(Number(event.target.value) || 0))); setLearners(next); setBoys((current) => Math.min(current, next)); }} />
          </label>
          <label className="mt-3 block text-sm font-semibold">Boys
            <input className={`${fieldClass} mt-1`} type="number" min={0} max={learners} step={1} value={boys} onChange={(event) => setBoys(Math.min(learners, Math.max(0, Math.floor(Number(event.target.value) || 0))))} />
          </label>
          <p className="mt-3 text-sm">{learners} learners · {Math.min(boys, learners)} boys · {girls} girls. Use this on the scheme cover.</p>
        </Panel>
      </div>
      <Panel className="space-y-2">
        <h2 className="font-display text-2xl">Before you print</h2>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {[
            "Name, school and phone are on the profile.",
            "The strand and every sub-strand are the ones you teach.",
            "Worked examples have units and a check.",
            "The paper says it was not issued by KNEC.",
            "Marks on the parts add up to the total.",
            "You have checked the current KICD design.",
          ].map((item) => <li key={item} className="rounded-lg bg-paper px-3 py-2">{item}</li>)}
        </ul>
        <div className="flex flex-wrap gap-3 pt-2 text-sm font-semibold">
          <Link to="/generate" search={{ from: "" }} className="text-leaf underline">New scheme</Link>
          <Link to="/create" className="text-leaf underline">Notes or exam</Link>
          <Link to="/past-papers" className="text-leaf underline">Practice papers</Link>
          <Link to="/library" className="text-leaf underline">Library</Link>
        </div>
      </Panel>
    </div>
  );
}
