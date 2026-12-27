import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AppShell } from "@/components/shell";
import { buttonClass, fieldClass, PageHeader, Panel } from "@/components/bits";
import {
  DAY_PASS_KES, FREE_TRIAL_DAYS, LAB_TRACKS, LEARN_GRADES, LIBRARY_CATALOGUE,
  SENIOR_CORE, SENIOR_PATHWAYS, dayPassCostKes, freeSubjectsFor, libraryCount,
  revisionQueue, scoreQuiz, type LearnGrade, type QuizItem,
} from "@/lib/learn-loop";

export const Route = createFileRoute("/learn")({
  head: () => ({
    meta: [
      { title: "Learn · IANTECH SCHEMES" },
      { name: "description", content: "Learn, do, prove and adapt: CBE digital library for Grades 7–11, adaptive competency checks, weakest-strand revision queue and computer labs." },
    ],
    links: [{ rel: "canonical", href: "https://schemes.iantech1.eu.cc/learn" }],
  }),
  component: () => <AppShell><LearnBody /></AppShell>,
});

/** Original sample items written for this site — not copied from any book. */
const SAMPLE = [
  { strand: "Numbers", subStrand: "Fractions", q: "What is 3/4 of 48?", options: ["32", "36", "40"], answer: 1, why: "48 ÷ 4 = 12, and 12 × 3 = 36." },
  { strand: "Algebra", subStrand: "Equations", q: "If 2x + 6 = 20, what is x?", options: ["6", "7", "13"], answer: 1, why: "2x = 14, so x = 7." },
  { strand: "Geometry", subStrand: "Angles", q: "Angles on a straight line add up to…", options: ["90°", "180°", "360°"], answer: 1, why: "A straight line is a half turn: 180°." },
];

function LearnBody() {
  const [grade, setGrade] = useState<LearnGrade>(8);
  const [picked, setPicked] = useState<(number | null)[]>(SAMPLE.map(() => null));
  const [learners, setLearners] = useState(1);
  const [days, setDays] = useState(30);
  const free = freeSubjectsFor(grade);
  const items: QuizItem[] = SAMPLE.map((s, i) => ({ strand: s.strand, subStrand: s.subStrand, correct: picked[i] === s.answer })).filter((_, i) => picked[i] !== null);
  const result = useMemo(() => scoreQuiz(items), [items]);
  const queue = useMemo(() => revisionQueue(items), [items]);
  const done = items.length === SAMPLE.length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <PageHeader title="Learn → Do → Prove → Adapt" />
      <p className="mb-6 max-w-3xl text-ink/80">
        Read the lesson, try the activity, prove it in a short competency check, then revise your weakest
        sub-strands first. {libraryCount()} subject books across Grades 7–11, two subjects free forever,
        {FREE_TRIAL_DAYS} days of everything free to start.
      </p>

      <Panel className="mb-6">
        <h2 className="font-display text-2xl">Digital library</h2>
        <div className="my-4 flex flex-wrap gap-2" role="tablist" aria-label="Grade">
          {LEARN_GRADES.map((g) => (
            <button key={g} type="button" onClick={() => setGrade(g)} aria-pressed={grade === g}
              className={buttonClass(grade === g ? "leaf" : "ghost")}>Grade {g}</button>
          ))}
        </div>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {LIBRARY_CATALOGUE[grade].map((subject) => (
            <li key={subject} className="flex items-center justify-between rounded-xl border border-line px-4 py-3">
              <span>{subject}</span>
              {free.includes(subject)
                ? <span className="rounded-full bg-leaf/15 px-2 py-0.5 text-xs font-semibold text-leaf">Free</span>
                : <span className="text-xs text-ink/60">Day pass</span>}
            </li>
          ))}
        </ul>
        {grade >= 10 && (
          <p className="mt-4 text-sm text-ink/80">
            Senior pathways: {SENIOR_PATHWAYS.join(" · ")}. Core for everyone: {SENIOR_CORE.join(", ")}, plus three selectives.
          </p>
        )}
        <p className="mt-3 text-sm"><Link to="/curriculum" className="font-semibold text-leaf underline">See the KICD strand map for each subject</Link></p>
      </Panel>

      <Panel className="mb-6">
        <h2 className="font-display text-2xl">Prove it — sample competency check</h2>
        {SAMPLE.map((s, i) => (
          <fieldset key={s.q} className="mt-5">
            <legend className="font-semibold">{i + 1}. {s.q} <span className="text-sm font-normal text-ink/60">({s.strand} · {s.subStrand})</span></legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {s.options.map((option, j) => (
                <button key={option} type="button" aria-pressed={picked[i] === j}
                  onClick={() => setPicked(picked.map((p, k) => (k === i ? j : p)))}
                  className={buttonClass(picked[i] === j ? "ink" : "ghost")}>{option}</button>
              ))}
            </div>
            {picked[i] !== null && <p className="mt-2 text-sm">{picked[i] === s.answer ? "Correct. " : "Not yet. "}{s.why}</p>}
          </fieldset>
        ))}
        {done && (
          <div className="mt-6 rounded-xl bg-paper p-4" role="status">
            <p className="font-semibold">Score {result.percent}% · competency band {result.band}</p>
            {queue.length
              ? <p className="mt-1 text-sm">Revision queue (weakest first): {queue.map((s) => `${s.subStrand} (${s.percent}%)`).join(", ")}. Revisit those sub-strands in the library, then try again — attempts are unlimited.</p>
              : <p className="mt-1 text-sm">Every sub-strand secure. Move to the next strand.</p>}
          </div>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <h2 className="font-display text-2xl">Computer labs</h2>
          <p className="mt-2 text-sm text-ink/80">Show me → guide me → let me try, in a safe sandbox where nothing real is sent or bought.</p>
          <ul className="mt-4 space-y-2">
            {LAB_TRACKS.map((track) => (
              <li key={track.name} className="flex justify-between rounded-xl border border-line px-4 py-3">
                <span>{track.name}</span><span className="text-ink/60">{track.activities} activities</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel>
          <h2 className="font-display text-2xl">Day-pass cost</h2>
          <p className="mt-2 text-sm text-ink/80">KES {DAY_PASS_KES} per learner per day by M-Pesa, choose your days, no auto-renewal. Teachers use planning tools free.</p>
          <label className="mt-4 block text-sm font-semibold">Learners
            <input type="number" min={1} max={500} value={learners} onChange={(e) => setLearners(Number(e.target.value))} className={`${fieldClass} mt-1`} />
          </label>
          <label className="mt-3 block text-sm font-semibold">Days
            <input type="number" min={1} max={366} value={days} onChange={(e) => setDays(Number(e.target.value))} className={`${fieldClass} mt-1`} />
          </label>
          <p className="mt-4 text-lg font-semibold" role="status">Total: KES {dayPassCostKes(learners, days).toLocaleString("en-KE")}</p>
        </Panel>
      </div>
    </div>
  );
}
