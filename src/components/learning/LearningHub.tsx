import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { buttonClass, fieldClass, PageHeader, Panel } from "@/components/bits";
import { BOOKS, CEA_QUESTIONS, LABS, PLANS, type Grade } from "@/lib/learning/catalog";
import { nextLevel, pickQuestions, premiumCostKes, scoreAttempt, type Answer } from "@/lib/learning/engine";

export function HubNav() {
  const links = [["/learn","Digital Library"],["/cea","Adaptive CEAs"],["/labs","Labs"],["/pricing","Pricing"],["/parents","Parents"],["/teachers","Teachers"]] as const;
  return <nav className="flex flex-wrap gap-2" aria-label="Learning hub">{links.map(([to,label]) => <Link key={to} to={to} className={buttonClass("ghost")}>{label}</Link>)}</nav>;
}
export function LibraryPage() {
  const [grade, setGrade] = useState<Grade>(7); const [query, setQuery] = useState("");
  const [saved, setSaved] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("ian-bookmarks") || "[]"); } catch { return []; } });
  const books = useMemo(() => BOOKS.filter((b) => b.grade === grade && b.subject.toLowerCase().includes(query.toLowerCase())), [grade, query]);
  const toggle = (key: string) => { const next = saved.includes(key) ? saved.filter((s) => s !== key) : [...saved, key]; setSaved(next); try { localStorage.setItem("ian-bookmarks", JSON.stringify(next)); } catch { /* offline bookmark is best-effort */ } };
  return <main className="mx-auto max-w-5xl space-y-4 px-4 py-8"><HubNav />
    <PageHeader eyebrow="LEARN → DO → PROVE → ADAPT" title="Digital Library" description="Interactive CBE books for Grades 7–11, organised strand → sub-strand → chapter. Two subjects stay free; bookmark a book to return to it offline." />
    <div className="flex flex-wrap gap-2"><select className={fieldClass + " max-w-44"} value={grade} onChange={(e) => setGrade(Number(e.target.value) as Grade)} aria-label="Grade">{[7,8,9,10,11].map((g) => <option key={g} value={g}>Grade {g}</option>)}</select>
    <input className={fieldClass + " max-w-sm"} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search subjects…" aria-label="Search subjects" /></div>
    <div className="grid gap-3 sm:grid-cols-2">{books.map((b) => { const key = `${b.grade}-${b.subject}`; return <Panel key={key}>
      <p className="text-sm font-semibold text-leaf">Grade {b.grade} {b.free ? "· FREE" : "· Premium"}</p>
      <h2 className="font-display text-2xl">{b.subject}</h2>
      <ul className="mt-2 list-disc pl-5 text-sm text-ink/80">{b.strands.map((s) => <li key={s}>{s}</li>)}</ul>
      <div className="mt-3 flex flex-wrap gap-2"><Link to="/cea" className={buttonClass("leaf")}>Prove it: take a CEA</Link>
      <button type="button" className={buttonClass("ghost")} onClick={() => toggle(key)} aria-pressed={saved.includes(key)}>{saved.includes(key) ? "Bookmarked ✓" : "Bookmark offline"}</button></div>
    </Panel>; })}</div>
    {!books.length ? <Panel>No subjects match that search for Grade {grade}.</Panel> : null}
  </main>;
}
export function CeaPage() {
  const subjects = [...new Set(CEA_QUESTIONS.map((q) => q.subject))];
  const [grade, setGrade] = useState(7); const [subject, setSubject] = useState(subjects[0]);
  const [answers, setAnswers] = useState<Answer[]>([]); const [level, setLevel] = useState(3); const [started, setStarted] = useState(false);
  const questions = pickQuestions(CEA_QUESTIONS, grade, subject, 10);
  const current = questions[answers.length]; const result = started && !current ? scoreAttempt(answers) : null;
  const answer = (chosen: number) => { if (!current) return; setLevel(nextLevel(level, chosen === current.answer)); setAnswers([...answers, { question: current, chosen }]); };
  return <main className="mx-auto max-w-3xl space-y-4 px-4 py-8"><HubNav />
    <PageHeader eyebrow="COMPETENCY EVALUATION ASSESSMENT" title="Adaptive CEA" description="Difficulty adapts after every answer (levels 1–8). At the end we name your weakest strands and what to revisit in the library." />
    {!started ? <Panel><div className="flex flex-wrap gap-2">
      <select className={fieldClass + " max-w-40"} value={grade} onChange={(e) => setGrade(Number(e.target.value))} aria-label="Grade">{[7,8,9,10,11].map((g) => <option key={g} value={g}>Grade {g}</option>)}</select>
      <select className={fieldClass + " max-w-64"} value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject">{subjects.map((s) => <option key={s}>{s}</option>)}</select>
      <button type="button" className={buttonClass("leaf")} onClick={() => { setAnswers([]); setLevel(3); setStarted(true); }}>Build my CEA</button></div>
      <p className="mt-2 text-sm text-ink/70">{questions.length} question(s) ready for Grade {grade} {subject}. More subjects join as the question bank grows — no fake questions.</p></Panel> : null}
    {started && current ? <Panel><p className="text-sm font-semibold text-leaf">Question {answers.length + 1} of {questions.length} · {current.strand} · Level {level}</p>
      <h2 className="mt-2 font-display text-2xl">{current.prompt}</h2>
      <div className="mt-4 grid gap-2">{current.choices.map((c, i) => <button key={c} type="button" className={buttonClass("ghost")} onClick={() => answer(i)}>{c}</button>)}</div></Panel> : null}
    {result ? <Panel><h2 className="font-display text-3xl">Score: {result.correct}/{result.total} ({result.pct}%)</h2>
      <h3 className="mt-3 font-semibold">Revisit these strands first</h3>
      <ul className="list-disc pl-5">{result.weakest.map((w) => <li key={w.strand}>{w.strand} — {w.correct}/{w.total} ({w.pct}%)</li>)}</ul>
      <div className="mt-4 flex flex-wrap gap-2"><Link to="/learn" className={buttonClass("leaf")}>Revisit in the Digital Library</Link>
      <button type="button" className={buttonClass("ghost")} onClick={() => setStarted(false)}>New CEA</button></div></Panel> : null}
  </main>;
}
export function LabsPage() {
  const [done, setDone] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("ian-labs") || "[]"); } catch { return []; } });
  const toggle = (id: string) => { const next = done.includes(id) ? done.filter((d) => d !== id) : [...done, id]; setDone(next); try { localStorage.setItem("ian-labs", JSON.stringify(next)); } catch { /* best effort */ } };
  return <main className="mx-auto max-w-5xl space-y-4 px-4 py-8"><HubNav />
    <PageHeader eyebrow="SHOW ME → GUIDE ME → LET ME TRY" title="IAN TECH Labs" description="Digital skills in a safe sandbox — nothing real is sent or bought. Labs need internet and work best with a keyboard." />
    <div className="grid gap-3 sm:grid-cols-2">{LABS.map((lab) => <Panel key={lab.id}>
      <h2 className="font-display text-2xl">{lab.title}</h2><p className="mt-1 text-sm text-ink/80">{lab.blurb}</p>
      <p className="mt-2 text-sm font-semibold">{lab.lessons} lessons · Premium for learners · included for teachers</p>
      <button type="button" className={buttonClass(done.includes(lab.id) ? "ink" : "leaf") + " mt-3"} onClick={() => toggle(lab.id)} aria-pressed={done.includes(lab.id)}>{done.includes(lab.id) ? "Completed ✓" : "Mark complete"}</button>
    </Panel>)}</div></main>;
}
export function PricingPage() {
  const [learners, setLearners] = useState(1); const [days, setDays] = useState(30);
  return <main className="mx-auto max-w-5xl space-y-4 px-4 py-8"><HubNav />
    <PageHeader eyebrow="7 DAYS PREMIUM FREE · NO AUTO-RENEWAL" title="Pricing" description="Start free. Premium is KES 10 per learner per day by M-Pesa token — you choose the days, unused days pause." />
    <div className="grid gap-3 md:grid-cols-3">{PLANS.map((p) => <Panel key={p.id}>
      <h2 className="font-display text-2xl">{p.name}</h2><p className="mt-1"><strong className="text-3xl">KES {p.priceKes}</strong> <span className="text-sm text-ink/70">{p.unit}</span></p>
      <ul className="mt-3 list-disc pl-5 text-sm text-ink/80">{p.features.map((f) => <li key={f}>{f}</li>)}</ul></Panel>)}</div>
    <Panel><h2 className="font-display text-2xl">Cost estimator</h2>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-sm font-semibold">Learners<input type="number" min={1} max={3} className={fieldClass + " mt-1 max-w-28"} value={learners} onChange={(e) => setLearners(Number(e.target.value))} /></label>
        <label className="text-sm font-semibold">Days<input type="number" min={1} max={365} className={fieldClass + " mt-1 max-w-28"} value={days} onChange={(e) => setDays(Number(e.target.value))} /></label>
        <p className="text-xl font-bold">KES {premiumCostKes(learners, days)}</p></div>
      <p className="mt-2 text-sm text-ink/70">Pay through the existing M-Pesa till flow on your desk; premium tokens activate on confirmation. Never enter your M-Pesa PIN on this site.</p>
      <Link to="/login" className={buttonClass("leaf") + " mt-3"}>Start 7 days free</Link></Panel>
  </main>;
}
export function ParentsPage() {
  return <main className="mx-auto max-w-3xl space-y-4 px-4 py-8"><HubNav />
    <PageHeader eyebrow="FOR PARENTS & GUARDIANS" title="Help at home, clearly" description="One parent phone can hold up to 3 learner profiles, each with its own PIN and progress. Students never sign in with their own phone number." />
    {[["Weekly progress","A plain-language summary of strands mastered and the three weakest strands to revise."],
      ["Homework help","Worked examples in the digital book show the method, not just the answer."],
      ["Safe and low-data","Shared family phone friendly, offline bookmarks, English/Kiswahili, no shame notifications."],
      ["You control days","Premium days are prepaid by M-Pesa token and pause when unused — no surprise renewal."]]
      .map(([t, d]) => <Panel key={t}><h2 className="font-display text-2xl">{t}</h2><p className="mt-1 text-ink/80">{d}</p></Panel>)}
    <Link to="/pricing" className={buttonClass("leaf")}>See family pricing</Link></main>;
}
export function TeachersPage() {
  return <main className="mx-auto max-w-3xl space-y-4 px-4 py-8"><HubNav />
    <PageHeader eyebrow="FREE FOR TEACHERS" title="Teacher tools" description="Up to 3 subjects at your level, free: strand-aware lesson planning, worksheets, CEAs, recommendations and curriculum coverage — beside your schemes desk." />
    {[["5E lesson planner","Engage, Explore, Explain, Elaborate, Evaluate — drafted from the strand, editable by you."],
      ["Worksheets & CEAs","Five-question topic worksheets and adaptive CEAs with weakest-strand class views."],
      ["Recommend resources","Send a book chapter or Lab to your class and track coverage against the curriculum map."],
      ["Projector friendly","Large-type presenter view for low-resolution classroom projectors."]]
      .map(([t, d]) => <Panel key={t}><h2 className="font-display text-2xl">{t}</h2><p className="mt-1 text-ink/80">{d}</p></Panel>)}
    <div className="flex flex-wrap gap-2"><Link to="/desk" className={buttonClass("leaf")}>Open my schemes desk</Link><Link to="/learn" className={buttonClass("ghost")}>Browse the library</Link></div></main>;
}
