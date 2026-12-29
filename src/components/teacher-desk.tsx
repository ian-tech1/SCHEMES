import { useMemo, useState } from "react";
import { buttonClass, fieldClass, PageHeader, Panel } from "@/components/bits";
import { createLocalNotes, notesExportData, notesToMarkdown } from "@/lib/generated-notes";
import { addToLibrary, classMemoryKey, coverage, DOC_KINDS, docOutline, libraryKey, normalizeKePhone, outlineMarkdown, paginate, PLANS, ROLES, searchLibrary, searchTopics, tickTaught, trialStatus, useFreeDocument, type ClassMemory, type DocKind, type LibraryItem, type TrialState } from "@/lib/teacher-desk";

const TOPICS = ["Fractions", "Decimals", "Ratio", "Algebra", "Geometry", "Data handling"];
function loadMemory(): ClassMemory {
  try { return JSON.parse(localStorage.getItem("ian-class-memory") || "null") ?? { classId: "my-class", taught: [], updatedAt: "" }; }
  catch { return { classId: "my-class", taught: [], updatedAt: "" }; }
}

export function TeacherDeskPage() {
  const [kind, setKind] = useState<DocKind>("scheme");
  const [subject, setSubject] = useState("Mathematics");
  const [strand, setStrand] = useState("Algebra");
  const [subStrand, setSubStrand] = useState("Linear equations");
  const [sourceMaterial, setSourceMaterial] = useState("");
  const [editedNotes, setEditedNotes] = useState("");
  const [mem, setMem] = useState<ClassMemory>(loadMemory);
  const [phone, setPhone] = useState("");
  const [grade, setGrade] = useState(7);
  const [weeks, setWeeks] = useState(12);
  const [page, setPage] = useState(1);
  const [topicQuery, setTopicQuery] = useState("");
  const [classId, setClassId] = useState("my-class");
  const [library, setLibrary] = useState<LibraryItem[]>(() => { try { return JSON.parse(localStorage.getItem(libraryKey()) || "[]"); } catch { return []; } });
  const [libraryQuery, setLibraryQuery] = useState("");
  const [trial, setTrial] = useState<TrialState>(() => { try { return JSON.parse(localStorage.getItem("ian-teacher-trial") || "null") ?? { freeDocumentsUsed: 0, startedAt: new Date().toISOString() }; } catch { return { freeDocumentsUsed: 0, startedAt: "" }; } });
  const saveToLibrary = () => {
    const item: LibraryItem = { id: `${kind}-g${grade}-${Date.now()}`, title: `${DOC_KINDS.find((d) => d.id === kind)?.label} — ${subject}`, kind, grade, subject, savedAt: new Date().toISOString(), markdown: kind === "notes" && editedNotes ? editedNotes : outlineMarkdown({ kind, grade, subject, strand, weeks }, outline) };
    const next = addToLibrary(library, item); setLibrary(next);
    try { localStorage.setItem(libraryKey(), JSON.stringify(next)); } catch { /* best-effort */ }
    if (!trialStatus(trial).exhausted) { const t = useFreeDocument(trial); setTrial(t); try { localStorage.setItem("ian-teacher-trial", JSON.stringify(t)); } catch { /* best-effort */ } }
  };
  const outline = useMemo(() => docOutline({ kind, grade, subject, strand, weeks }), [kind, grade, subject, strand, weeks]);
  const outlinePage = paginate(outline, page, 6);
  const visibleTopics = searchTopics(TOPICS, topicQuery);
  const downloadOutline = () => {
    const blob = new Blob([kind === "notes" && editedNotes ? editedNotes : outlineMarkdown({ kind, grade, subject, strand, weeks }, outline)], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `teacher-desk-${kind}-grade${grade}.md`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const switchClass = (id: string) => {
    setClassId(id);
    try { setMem(JSON.parse(localStorage.getItem(classMemoryKey(id)) || "null") ?? { classId: id, taught: [], updatedAt: "" }); }
    catch { setMem({ classId: id, taught: [], updatedAt: "" }); }
  };
  const cov = coverage(mem, TOPICS);
  const tick = (topic: string) => { const next = tickTaught(mem, topic); setMem(next); try { localStorage.setItem(classMemoryKey(classId), JSON.stringify(next)); } catch { /* best-effort */ } };
  return (
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-8">
      <PageHeader eyebrow="TEACHER DESK" title="Schemes, lessons, CATs, exams & records" description="Pick a document, tick topics as you teach them — class memory remembers where each class reached." />
      <Panel>
        <div className="flex flex-wrap gap-2">{DOC_KINDS.map((d) => (
          <button key={d.id} type="button" aria-pressed={kind === d.id} onClick={() => setKind(d.id)} className={buttonClass(kind === d.id ? "leaf" : "ghost")}>{d.label}</button>))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={fieldClass + " max-w-52"} value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject" />
          <input className={fieldClass + " max-w-52"} value={strand} onChange={(e) => setStrand(e.target.value)} aria-label="Strand" />
          <label className="text-sm">Grade <input type="number" min={1} max={12} className={fieldClass + " max-w-20"} value={grade} onChange={(e) => setGrade(Number(e.target.value) || 7)} aria-label="Grade" /></label>
          <label className="text-sm">Weeks <input type="number" min={1} max={20} className={fieldClass + " max-w-20"} value={weeks} onChange={(e) => { setWeeks(Number(e.target.value) || 12); setPage(1); }} aria-label="Weeks" /></label>
          <button type="button" className={buttonClass("leaf")} onClick={downloadOutline}>⬇ Download outline (offline)</button>
          <button type="button" className={buttonClass("ghost")} onClick={() => window.print()}>🖨 Print</button>
          <button type="button" className={buttonClass("ghost")} onClick={saveToLibrary}>📚 Save to library</button>
        </div>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm" start={(outlinePage.page - 1) * 6 + 1}>{outlinePage.rows.map((line) => <li key={line}>{line}</li>)}</ol>
        {outlinePage.pages > 1 ? (
          <div className="mt-2 flex items-center gap-2 text-sm">
            <button type="button" className={buttonClass("ghost")} disabled={outlinePage.page <= 1} onClick={() => setPage(outlinePage.page - 1)}>← Prev</button>
            <span>Page {outlinePage.page} of {outlinePage.pages}</span>
            <button type="button" className={buttonClass("ghost")} disabled={outlinePage.page >= outlinePage.pages} onClick={() => setPage(outlinePage.page + 1)}>Next →</button>
          </div>) : null}
      </Panel>
      {kind === "notes" ? (
        <Panel>
          <h2 className="font-display text-2xl">Generated notes — editable preview</h2>
          <p className="text-sm">Paste your own source material first; notes are built from it only. Anything missing stays as [Teacher to complete: …] — nothing is invented. Edit below, then download or save to library.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input className={fieldClass + " max-w-52"} value={subStrand} onChange={(e) => setSubStrand(e.target.value)} aria-label="Sub-strand" placeholder="Sub-strand" />
            <button type="button" className={buttonClass("leaf")} onClick={() => setEditedNotes(notesToMarkdown(createLocalNotes({ grade, subject, strand, subStrand, sourceMaterial })))}>Generate notes</button>
            <button type="button" className={buttonClass("ghost")} disabled={!editedNotes} onClick={() => {
              const data = notesExportData(createLocalNotes({ grade, subject, strand, subStrand, sourceMaterial }));
              const blob = new Blob([data.wordHtml], { type: "application/msword" });
              const url = URL.createObjectURL(blob); const a = document.createElement("a");
              a.href = url; a.download = `${data.fileName}.doc`; a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}>⬇ Word (.doc)</button>
            <button type="button" className={buttonClass("ghost")} onClick={() => window.print()}>🖨 Print / PDF</button>
          </div>
          <textarea className={fieldClass + " mt-2 w-full"} rows={5} value={sourceMaterial} onChange={(e) => setSourceMaterial(e.target.value)} aria-label="Source material" placeholder="Paste textbook extract / your own material here (optional but recommended)…" />
          <textarea className={fieldClass + " mt-2 w-full font-mono text-sm"} rows={18} value={editedNotes} onChange={(e) => setEditedNotes(e.target.value)} aria-label="Editable notes preview" placeholder="Tap Generate notes — objectives, key vocabulary, key points, examples, activities, assessment, homework and summary appear here for editing." />
        </Panel>
      ) : null}
      <Panel>
        <h2 className="font-display text-2xl">Class memory — {cov.done}/{cov.total} taught ({cov.percent}%)</h2>
        {cov.next ? <p className="text-sm">Next up: <strong>{cov.next}</strong></p> : <p className="text-sm">All topics taught ✓</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <input className={fieldClass + " max-w-52"} value={classId} onChange={(e) => switchClass(e.target.value)} aria-label="Class name" placeholder="Class e.g. Grade 7 North" />
          <input className={fieldClass + " max-w-52"} value={topicQuery} onChange={(e) => setTopicQuery(e.target.value)} aria-label="Search topics" placeholder="Search topics…" />
        </div>
        <div className="mt-2 space-y-1">{visibleTopics.map((t) => (
          <label key={t} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={mem.taught.includes(t)} onChange={() => tick(t)} /> {t}
          </label>))}
        </div>
      </Panel>
      <Panel>
        <h2 className="font-display text-2xl">My library ({library.length})</h2>
        <p className="text-sm">{trialStatus(trial).exhausted ? "Free trial document used on this device — choose a plan below to continue." : `Free trial: ${trialStatus(trial).remaining} document(s) remaining on this device.`} Saved outlines stay on this phone and work offline.</p>
        <input className={fieldClass + " mt-2 max-w-60"} value={libraryQuery} onChange={(e) => setLibraryQuery(e.target.value)} placeholder="Search library…" aria-label="Search library" />
        <ul className="mt-2 space-y-1 text-sm">{searchLibrary(library, libraryQuery).slice(0, 10).map((i) => (
          <li key={i.id}><strong>{i.title}</strong> · Grade {i.grade} · {new Date(i.savedAt).toLocaleDateString()}</li>))}
          {library.length === 0 ? <li>No saved documents yet — create one above and tap “Save to library”.</li> : null}
        </ul>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-4">{PLANS.map((p) => (
        <Panel key={p.id}><h3 className="font-display text-xl">{p.name}</h3>
          <p><strong className="text-2xl">KES {p.priceKes}</strong> <span className="text-sm">{p.unit}</span></p>
          <ul className="mt-2 list-disc pl-5 text-sm">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
        </Panel>))}
      </div>
      <Panel>
        <h2 className="font-display text-2xl">Sign in with phone</h2>
        <p className="text-sm">Enter your Kenyan number; a one-time code is sent once SMS sign-in is enabled by the school admin.</p>
        <input className={fieldClass + " mt-2 max-w-60"} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0712 345 678" aria-label="Phone number" />
        <p className="mt-1 text-sm">{phone ? (normalizeKePhone(phone) ? `Ready: ${normalizeKePhone(phone)}` : "That number does not look Kenyan yet.") : ""}</p>
      </Panel>
      <Panel>
        <h2 className="font-display text-2xl">Heads, BOM, SBA & parents</h2>
        <ul className="mt-2 space-y-1 text-sm">{Object.entries(ROLES).map(([role, actions]) => (
          <li key={role}><strong className="capitalize">{role}:</strong> {actions.join(" · ")}</li>))}
        </ul>
      </Panel>
    </main>
  );
}
