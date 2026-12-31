import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { AppShell, useDesk } from "@/components/shell";
import { PageHeader, Panel, buttonClass, fieldClass } from "@/components/bits";
import { generateDocumentQueued } from "@/lib/generation-queue";
import { getDocument } from "@/lib/cbe.functions";
import { downloadDocument, type ExportDoc } from "@/lib/export-docs";
import { PRACTICE_SERIES, type PracticeSeriesId } from "@/lib/exam-series";
import { strandsFor } from "@/lib/curriculum";
import { designFor, subStrandTitle } from "@/lib/kicd";
import { subjectsForPathway } from "@/lib/secondary-quality";
import { DEFAULT_SCHEME_COLUMNS } from "@/lib/scheme-format";
import { AI_PRACTICE_NOTICE, LICENSED_PAPERS, OFFICIAL_KNEC_RESOURCES, PRACTICE_YEAR_NOTICE } from "@/lib/past-paper-resources";

export const Route = createFileRoute("/past-papers")({
  head: () => ({
    meta: [
      { title: "Practice Papers · IANTECH SCHEMES" },
      { name: "description", content: "Create Kenya CBE practice papers for KPSEA, KJSEA and KCSE preparation with learner questions and teacher marking guidance." },
    ],
    links: [{ rel: "canonical", href: "https://schemes.iantech1.eu.cc/past-papers" }],
  }),
  component: PastPapersPage,
});

const CURRENT_YEAR = new Date().getFullYear(); const PAPER_YEARS = Array.from({ length: CURRENT_YEAR - 1999 }, (_, index) => CURRENT_YEAR - index); const BRAIN_SKILLS = [   "Balanced brain skills — recall, understanding, application, analysis and evaluation",   "Recall and understanding",   "Application and problem solving",   "Analysis, reasoning and evaluation",   "Creative, practical and communication skills", ];

function kjseaNote(seriesId: string, grade: string, subject: string, year: number) {
  if (seriesId === "junior" && grade === "Grade 9" && subject.toLowerCase().includes("math") && year >= 2025) {
    return `AI practice layout reference only: the Grade 9 Mathematics template uses Section A (20 multiple-choice items) and Section B (20 structured items). Choosing ${year} does not select a real KNEC paper.`;
  }
  return `AI-generated ${subject} practice. ${year} is a style reference only; it is not an official KNEC paper or a claim that a paper from that year is available.`;
}

function currentTerm() {
  const month = new Date().getMonth() + 1;
  if (month <= 4) return "Term 1";
  if (month <= 8) return "Term 2";
  return "Term 3";
}

function paperScope(subject: string, grade: string) {
  const design = designFor(subject, grade);
  const first = design?.strands[0];
  if (first) {
    const titles = first.subStrands.slice(0, 4).map((sub) => subStrandTitle(sub, grade)).filter((title) => title.length >= 2);
    const topic = titles[0] || first.strand;
    return {
      strand: first.strand,
      substrand: topic,
      substrands: titles.length ? titles : [topic],
      selectedTopics: (titles.length ? titles : [topic]).map((title) => ({
        strand: first.strand,
        topic: title,
        pagesFrom: "",
        pagesTo: "",
        subtopics: [] as { title: string; pagesFrom: string; pagesTo: string }[],
      })),
    };
  }
  const starter = strandsFor(subject, grade)[0];
  const titles = (starter?.substrands ?? [subject]).slice(0, 4);
  const strand = starter?.strand || subject;
  return {
    strand,
    substrand: titles[0] || subject,
    substrands: titles,
    selectedTopics: titles.map((title) => ({ strand, topic: title, pagesFrom: "", pagesTo: "", subtopics: [] as { title: string; pagesFrom: string; pagesTo: string }[] })),
  };
}

function PastPapersPage() {
  return <AppShell><PastPapersBody /></AppShell>;
}

function PastPapersBody() {
  const { me } = useDesk();
  const [seriesId, setSeriesId] = useState<PracticeSeriesId>("junior");
  const series = PRACTICE_SERIES.find((item) => item.id === seriesId) ?? PRACTICE_SERIES[2]!;
  const [grade, setGrade] = useState(series.grades.at(-1) ?? "Grade 9");
  const [subject, setSubject] = useState("Mathematics");
  const [pathway, setPathway] = useState("STEM");
  const [paperYear, setPaperYear] = useState(CURRENT_YEAR); const [brainSkill, setBrainSkill] = useState(BRAIN_SKILLS[0]!);
  const [busy, setBusy] = useState("");
  const subjects = useMemo(
    () => subjectsForPathway(series.level, grade, pathway),
    [series.level, grade, pathway],
  );
  const ready = Boolean(me && (me.profile.role === "admin" || (me.profile.displayName.length >= 2 && me.profile.schoolName.length >= 2 && me.profile.phone.replace(/\D/g, "").length >= 9)));

  function chooseSeries(nextId: PracticeSeriesId) {
    const next = PRACTICE_SERIES.find((item) => item.id === nextId) ?? series;
    const nextGrade = next.grades.at(-1) ?? next.grades[0] ?? grade;
    const nextSubjects = subjectsForPathway(next.level, nextGrade, pathway);
    setSeriesId(next.id);
    setGrade(nextGrade);
    setSubject(nextSubjects.includes(subject) ? subject : nextSubjects[0] ?? "Mathematics");
  }

  async function writeAndSave() {
    if (!ready) {
      toast.error("Add your name, school and phone on your profile first. They go on the paper.");
      return;
    }
    const scope = paperScope(subject, grade);
    const kjsea = series.id === "junior" && grade === "Grade 9" && subject.toLowerCase().includes("math") && paperYear >= 2025;
    setBusy("Preparing your paper request…");
    const result = await generateDocumentQueued({
      kind: "exam",
      level: series.level,
      grade,
      subject,
      strand: scope.strand,
      substrand: scope.substrand,
      substrands: scope.substrands,
      selectedTopics: scope.selectedTopics,
      term: currentTerm(),
      year: paperYear,
      weekFrom: 1,
      weekTo: 1,
      lessonsPerWeek: 1,
      pathway: series.level === "senior" ? pathway : "",
      startFrom: "",
      endAt: "",
      stream: "",
      questionCount: kjsea ? 40 : series.questionCount,
      questionTypes: kjsea ? ["mcq", "structured"] : series.questionTypes,
      questionDifficulty: "balanced",
      assessmentMode: kjsea ? "kjsea-format" : "practice",
      depth: "full",
      teacherGuidance: `${series.guidance} Set this as an AI-written ${series.label} practice paper using ${paperYear} only as a style reference, not as a source paper. Brain skills focus: ${brainSkill}. Generate every question originally for this paper; do not copy, reproduce or closely paraphrase any KNEC or past-paper question, and do not claim KNEC issued it. Include a complete marking scheme that awards every mark, gives acceptable alternative answers and method marks, and maps each item to its brain skill in the table of specification.`,
      columns: DEFAULT_SCHEME_COLUMNS,
      textbooks: [],
      lessonMinutes: 40,
      termStart: "",
      reflectionMode: "prompt",
      coverNote: `School practice paper in the style of the ${paperYear} series. Not an official KNEC paper.`,
      assessmentMethods: ["Written exercise"],
      showApproval: false,
      safetyNote: false,
      tocPhotos: [],
      rememberColumns: false,
      learners: 0,
      boys: 0,
      girls: 0,
      hodName: "",
      preparedOn: "",
      doubleLesson: 0,
      homeworkDay: "",
      room: "",
    }, (state) => setBusy(state === "queued" ? "Queued — waiting for an available writer…" : state === "processing" ? "Your paper is being written by the configured AI writers…" : "Saving your completed paper to your library…"));
    if (!result.ok) {
      toast.error(result.error);
      setBusy("");
      return;
    }
    setBusy("Saving both PDFs to your phone…");
    const loaded = await getDocument({ data: result.id });
    if (!loaded.ok) {
      toast.error(loaded.error);
      setBusy("");
      return;
    }
    if (loaded.doc.redacted) {
      toast.error("The paper is in your library. Unlock it there before the files can be saved.");
      setBusy("");
      return;
    }
    const base: Omit<ExportDoc, "copy"> = {
      kind: loaded.doc.kind,
      title: loaded.doc.title,
      grade: loaded.doc.grade,
      subject: loaded.doc.subject,
      strand: loaded.doc.strand,
      substrand: loaded.doc.substrand,
      term: loaded.doc.term,
      year: loaded.doc.year,
      weekFrom: loaded.doc.weekFrom,
      weekTo: loaded.doc.weekTo,
      lessonsPerWeek: loaded.doc.lessonsPerWeek,
      pathway: loaded.doc.pathway,
      schoolName: loaded.doc.schoolName,
      teacherName: loaded.doc.teacherName,
      phone: loaded.doc.phone,
      stream: loaded.doc.stream,
      startFrom: loaded.doc.startFrom,
      endAt: loaded.doc.endAt,
      level: loaded.doc.level,
      body: loaded.doc.body,
      branding: loaded.doc.branding,
    };
    await downloadDocument({ ...base, copy: "learner" }, "pdf");
    await downloadDocument({ ...base, copy: "teacher" }, "pdf");
    toast.success(`${loaded.doc.title} learner PDF and teacher marking PDF downloaded.`);
    setBusy("");
  }

  return (
    <div className="space-y-4">
      <PageHeader title={AI_PRACTICE_NOTICE} description={`Create original AI-written classroom practice for KPSEA, KJSEA and KCSE preparation. ${PRACTICE_YEAR_NOTICE} AI papers do not reproduce live papers.`} />
      <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Practice paper series">
        {PRACTICE_SERIES.map((item) => (
          <button key={item.id} type="button" aria-pressed={seriesId === item.id} className={`rounded-2xl border p-4 text-left ${seriesId === item.id ? "border-leaf bg-leaf/10" : "border-line bg-card"}`} onClick={() => chooseSeries(item.id)}>
            <p className="font-display text-xl">{item.label}</p>
            <p className="mt-1 text-sm text-ink/75">{item.note}</p>
          </button>
        ))}
      </div>
      <Panel className="space-y-3">
        <h2 className="font-display text-2xl">Write an AI practice paper</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Grade
            <select className={`${fieldClass} mt-1`} value={grade} onChange={(event) => {
              const next = event.target.value;
              const nextSubjects = subjectsForPathway(series.level, next, pathway);
              setGrade(next);
              setSubject(nextSubjects.includes(subject) ? subject : nextSubjects[0] ?? "Mathematics");
            }}>{series.grades.map((item) => <option key={item}>{item}</option>)}</select>
          </label>
          <label className="text-sm font-semibold">Learning area
            <select className={`${fieldClass} mt-1`} value={subject} onChange={(event) => setSubject(event.target.value)}>{subjects.map((item) => <option key={item}>{item}</option>)}</select>
          </label>
          <label className="text-sm font-semibold">Practice style reference year (not an official paper)
            <select className={`${fieldClass} mt-1`} value={paperYear} onChange={(event) => setPaperYear(Number(event.target.value))}>{PAPER_YEARS.map((item) => <option key={item} value={item}>{item}{item === 2026 ? " — KJSEA / current" : ""}</option>)}</select>
            <span className="mt-1 block max-w-md text-xs font-normal text-ink/65">{PRACTICE_YEAR_NOTICE}</span>
          </label>
          <label className="text-sm font-semibold">Brain skills focus<select className={`${fieldClass} mt-1`} value={brainSkill} onChange={(event) => setBrainSkill(event.target.value)}>{BRAIN_SKILLS.map((item) => <option key={item}>{item}</option>)}</select></label>{series.level === "senior" ? <label className="text-sm font-semibold">Pathway
            <select className={`${fieldClass} mt-1`} value={pathway} onChange={(event) => {
              const next = event.target.value;
              const nextSubjects = subjectsForPathway(series.level, grade, next);
              setPathway(next);
              setSubject(nextSubjects.includes(subject) ? subject : nextSubjects[0] ?? "Mathematics");
            }}><option>STEM</option><option>Social Sciences</option><option>Arts and Sports Science</option></select>
          </label> : null}
        </div>
        <p className="rounded-lg bg-gold/15 p-3 text-sm text-ink/80">{kjseaNote(series.id, grade, subject, paperYear)}</p>
        {!ready ? <p className="rounded-lg bg-gold/15 p-3 text-sm">Add your name, school and phone on your profile before the first paper. <Link to="/profile" className="font-semibold text-leaf underline">Open profile</Link></p> : null}
        <button type="button" className={buttonClass("leaf")} disabled={!!busy || !ready} aria-busy={Boolean(busy)} onClick={() => void writeAndSave().catch((error: unknown) => { toast.error(error instanceof Error ? error.message : "The paper could not be saved."); setBusy(""); })}>{busy || "Write and save both PDFs"}</button>
        <p className="text-xs text-ink/65">The files land in your phone’s downloads. The same paper stays in your library if you need it again. A teacher still checks every mark against the current KICD design.</p>
      </Panel>
      <Panel className="space-y-2">
        <h2 className="font-display text-2xl">What the paper follows</h2>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {[
            "One idea per item, with a command word the grade can read.",
            "A short Kenyan context before structured parts.",
            "Marks shown on each part, and a marking guide that awards every mark.",
            "A table of specification, candidate lines and an objective answer grid on the PDF.",
            "CBC bands on the teacher file: Exceeds, Meets, Approaches, Below.",
            "A clear line that the paper was not issued by KNEC.",
          ].map((item) => <li key={item} className="rounded-lg bg-paper px-3 py-2">{item}</li>)}
        </ul>
      </Panel>
      <Panel className="space-y-3">
        <h2 className="font-display text-2xl">Official KNEC resources</h2>
        <p className="text-sm text-ink/75">These links go only to KNEC’s official downloads hub. KNEC does not publicly list real past papers there; no year selector on this page provides one.</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {OFFICIAL_KNEC_RESOURCES.map((resource) => (
            <li key={resource.id} className="rounded-xl border border-line bg-paper p-4">
              <a className="font-semibold text-leaf underline" href={resource.href} target="_blank" rel="noreferrer">{resource.label}</a>
              <p className="mt-1 text-sm text-ink/75">{resource.description}</p>
              <p className="mt-2 text-xs text-ink/60">Source: {resource.source}</p>
            </li>
          ))}
        </ul>
      </Panel>
      {LICENSED_PAPERS.length ? <Panel className="space-y-3">
        <h2 className="font-display text-2xl">Licensed papers</h2>
        <p className="text-sm text-ink/75">Only verified licensed copies appear here, with the source and licence shown on each resource.</p>
        <ul className="grid gap-3 sm:grid-cols-2">{LICENSED_PAPERS.map((paper) => (
          <li key={paper.id} className="rounded-xl border border-line bg-paper p-4">
            <a className="font-semibold text-leaf underline" href={paper.href} target="_blank" rel="noreferrer">{paper.title}</a>
            <p className="mt-1 text-sm">{paper.exam} {paper.year} · {paper.subject}</p>
            <p className="mt-2 text-xs text-ink/60">Source: {paper.source} · Licence: {paper.license}</p>
          </li>
        ))}</ul>
      </Panel> : null}
    </div>
  );
}
