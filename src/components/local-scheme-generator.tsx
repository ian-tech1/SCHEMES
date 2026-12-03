import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Panel, Field, buttonClass, fieldClass } from "@/components/bits";
import {
  ENGINES,
  checkChromeAI,
  generateWithEngine,
  unloadCurrentEngine,
  summarizeWithChrome,
  type Engine,
  type LocalModelId,
  type LoadProgress,
} from "@/lib/local-ai";

type DraftKind = "scheme" | "lesson" | "notes" | "revision";
type Grade9NotesReference = { purpose?: string; subjects?: { name: string; strands: string[]; observedTopics: string[] }[] };

function normalizeSubject(value: string): string {
  return value.toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]/g, "");
}

function selectedGradeNumber(value: string): 8 | 9 | undefined {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (normalized === "8" || normalized === "grade8") return 8;
  if (normalized === "9" || normalized === "grade9") return 9;
  return undefined;
}

function subjectMatches(referenceName: string, selectedName: string): boolean {
  const indexed = normalizeSubject(referenceName);
  const selected = normalizeSubject(selectedName);
  if (indexed === selected || indexed.includes(selected) || selected.includes(indexed)) return true;
  if (indexed === "cre") return /christian|cre/.test(selected);
  if (indexed.includes("islamicreligiouseducation")) return /islamic|ire/.test(selected);
  return false;
}

const DRAFT_KINDS: { id: DraftKind; label: string; hint: string }[] = [
  { id: "scheme", label: "Scheme of work", hint: "Weeks, lessons, outcomes, experiences and assessment" },
  { id: "lesson", label: "Lesson plan", hint: "A teachable lesson with timing, support and extension" },
  { id: "notes", label: "Learner notes", hint: "Definitions, examples, practice and an answer key" },
  { id: "revision", label: "Revision quiz", hint: "Questions, answers and marking guidance" },
];

export function LocalSchemeGenerator() {
  const [engine, setEngine] = useState<Engine>("transformers");
  const [modelId, setModelId] = useState<LocalModelId>(ENGINES[2].models[0].id);
  const [chromeStatus, setChromeStatus] = useState<"available" | "downloadable" | "unavailable" | "checking">("checking");
  const [grade, setGrade] = useState("Grade 7");
  const [subject, setSubject] = useState("Mathematics");
  const [draftKind, setDraftKind] = useState<DraftKind>("scheme");
  const [strand, setStrand] = useState("Measurement");
  const [substrand, setSubstrand] = useState("Area");
  const [coverage, setCoverage] = useState("Measurement: Area\nMeasurement: Volume and capacity");
  const [term, setTerm] = useState("Term 3");
  const [weeks, setWeeks] = useState("1-4");
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const [kenyanContext, setKenyanContext] = useState(true);
  const [extra, setExtra] = useState("");
  const [maxTokens, setMaxTokens] = useState(1536);
  const [temperature, setTemperature] = useState(0.65);
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [streaming, setStreaming] = useState(false);

  useEffect(() => {
    checkChromeAI().then(setChromeStatus).catch(() => setChromeStatus("unavailable"));
  }, []);

  const engineDef = ENGINES.find((e) => e.id === engine)!;
  const models = engineDef.models;

  function onProgress(p: LoadProgress) {
    if (p.status === "progress" && p.progress != null) {
      const pct = Math.round(p.progress * 100);
      setProgress(`${p.text || "Loading"} ${pct}%`);
    } else if (p.status === "ready") {
      setProgress("Model ready. Generating…");
    } else {
      setProgress(p.text || "Loading…");
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStreaming(true);
    setOutput("");
    setProgress("Preparing…");

    const selectedKind = DRAFT_KINDS.find((item) => item.id === draftKind)!;
    let referenceContext = "";
    const referenceGrade = selectedGradeNumber(grade);
    if (draftKind === "notes" && referenceGrade) {
      try {
        const response = await fetch(`/grade${referenceGrade}-notes-reference.json`);
        if (response.ok) {
          const reference = await response.json() as Grade9NotesReference;
          const match = reference.subjects?.find((item) => subjectMatches(item.name, subject));
          if (match) {
            referenceContext = [
              "Optional Grade 9 reference index from the teacher-supplied notes archive (topic headings only; not source textbook prose and not an official curriculum design). Use only to help recognize relevant vocabulary and likely coverage. The teacher's selected coverage above overrides it.",
              `Possible strands: ${match.strands.join("; ")}.`,
              `Observed topic headings: ${match.observedTopics.join("; ")}.`,
            ].join(" ");
          }
        }
      } catch {
        // Local generation remains available if this optional reference index cannot load.
      }
    }
    const prompt = [
      `You are a Kenyan teacher writing a ${selectedKind.label} using Competency Based Education (CBE / CBC).`,
      ``,
      `Document type: ${selectedKind.label}. ${selectedKind.hint}.`,
      `Grade: ${grade}`,
      `Learning area: ${subject}`,
      `Strand: ${strand}`,
      `Sub-strand: ${substrand}`,
      `Selected strand and sub-strand coverage (preserve every strand as a strand; never turn one selected strand into another strand's sub-strand):\n${coverage.trim() || `${strand}: ${substrand}`}`,
      `Term: ${term}`,
      `Weeks: ${weeks}`,
      draftKind === "lesson" ? "Write one complete lesson with timed phases, learner actions, support, extension and assessment." : "",
      draftKind === "notes" ? "Write focused classroom-ready notes: a concise summary; contents with Strand, Sub-strand and generated-chapter page only; 3 measurable outcomes; prerequisite; 6–8 useful terms; one teaching section per selected sub-strand with exact strand/sub-strand labels and 4–5 short labelled categories (Concept, Rules, Method, Application, Common misconception); exactly two fully worked, topic-specific examples per sub-strand; eight varied practice questions with eight matching worked solutions; four corrected mistakes; five recap points. For Mathematics use the correct rule for the exact named topic, show calculations and units, and never substitute generic division/grouping examples. Do not repeat sections or pad. Do not invent textbook page references or copy the supplied notes." : "",
      referenceContext,
      draftKind === "revision" ? `Write a classroom revision quiz with marks. ${includeAnswers ? "Include the complete answer key and marking guidance." : "Do not include answers, hints or marking guidance."}` : "",
      draftKind === "scheme" ? "For every lesson include the exact strand, child sub-strand, specific learning outcomes, learning experiences, key inquiry questions, resources and assessment." : "",
      kenyanContext ? "Use familiar Kenyan school, home or community contexts only where they genuinely fit; do not invent official KICD or KNEC claims." : "Avoid location-specific examples unless they clarify the concept.",
      extra.trim() ? `Extra instructions: ${extra.trim()}` : "",
      ``,
      `Stay inside the selected grade, learning area and coverage. Use simple, classroom-ready language. For notes, explain and teach rather than merely listing facts; do not copy or closely paraphrase supplied commercial notes.`,
      `Output in plain text with clear headings and no markdown code fence.`,
    ].filter(Boolean).join("\n");

    try {
      const text = await generateWithEngine(engine, modelId, prompt, {
        maxNewTokens: maxTokens,
        temperature,
        onProgress,
        onToken: (token) => {
          setOutput((prev) => prev + token);
        },
      });
      // WebLLM streams through onToken; Transformers.js and Chrome return one
      // completed string. Always commit the returned text so non-streaming
      // engines never finish with an apparently empty draft.
      setOutput(text);
      setProgress("");
      toast.success("Local scheme draft ready.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Local generation failed.";
      toast.error(message);
      setProgress("");
    } finally {
      setBusy(false);
      setStreaming(false);
    }
  }

  function downloadDraft() {
    if (!output) return;
    const blob = new Blob([output], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${draftKind}-${grade.replace(/\s+/g, "-")}-${subject.replace(/\s+/g, "-")}.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Draft downloaded.");
  }

  async function summarize() {
    if (!output) return;
    setBusy(true);
    try {
      const summary = await summarizeWithChrome(output);
      if (summary) {
        setOutput((prev) => `${prev}\n\n--- Key points ---\n${summary}`);
        toast.success("Summary added.");
      } else toast.error("Chrome Summarizer returned no summary.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Chrome Summarizer not available.");
    }
    setBusy(false);
  }

  async function unload() {
    try { await unloadCurrentEngine(); toast.success("Model unloaded from memory."); }
    catch (error) { toast.error(error instanceof Error ? error.message : "The model could not be unloaded."); }
  }

  async function copyDraft() {
    try { await navigator.clipboard.writeText(output); toast.success("Copied."); }
    catch { toast.error("Clipboard access is unavailable. Select the draft text and copy it manually."); }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-4xl leading-tight">Local AI writer</h1>
        <p className="mt-2 max-w-2xl text-ink/80">
          Generate drafts with a model running in your browser; your prompt and draft stay on this device. No API key is needed.
          Grade 8/9 notes may download the matching static topic index, but your content is not sent with that request. Streaming is used when the engine supports it.
        </p>
        {selectedGradeNumber(grade) && draftKind === "notes" ? <p className="mt-2 max-w-2xl text-sm text-ink/75"><a className="font-semibold text-leaf underline" href={`/grade${selectedGradeNumber(grade)}-notes-reference.zip`} download>Download the compact Grade {selectedGradeNumber(grade)} topic index (ZIP)</a>. It is under 1 MB and contains topic headings and a writing guide only—not the complete notes archive or textbook content. Grade 8 coverage is partial; use the teacher-selected scope for topics not represented in the index. The Local AI writer uses matching subject headings as optional guidance.</p> : null}
      </div>

      <Panel>
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Engine" hint="Chrome built-in is fastest if available. WebLLM is the most powerful. Transformers.js works everywhere.">
            <select
              className={fieldClass}
              value={engine}
              disabled={busy}
              onChange={(e) => {
                const next = e.target.value as Engine;
                setEngine(next);
                const def = ENGINES.find((item) => item.id === next)!;
                setModelId(def.models[0].id);
              }}
            >
              {ENGINES.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label}
                  {e.id === "chrome" ? ` (${chromeStatus})` : ""}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Model" hint={models.find((m) => m.id === modelId)?.note}>
            <select
              className={fieldClass}
              value={modelId}
              disabled={busy}
              onChange={(e) => setModelId(e.target.value as LocalModelId)}
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} — {m.note}
                </option>
              ))}
            </select>
          </Field>

          <Field label="What should local AI write?" hint={DRAFT_KINDS.find((item) => item.id === draftKind)?.hint}>
            <select className={fieldClass} value={draftKind} disabled={busy} onChange={(e) => setDraftKind(e.target.value as DraftKind)}>
              {DRAFT_KINDS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={`Max tokens: ${maxTokens}`}>
              <input
                type="range"
                min={128}
                max={3072}
                step={64}
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                disabled={busy}
                className="w-full"
              />
            </Field>
            <Field label={`Temperature: ${temperature.toFixed(2)}`}>
              <input
                type="range"
                min={0.1}
                max={1.2}
                step={0.05}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                disabled={busy}
                className="w-full"
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Grade">
              <input className={fieldClass} value={grade} onChange={(e) => setGrade(e.target.value)} disabled={busy} />
            </Field>
            <Field label="Learning area">
              <input className={fieldClass} value={subject} onChange={(e) => setSubject(e.target.value)} disabled={busy} />
            </Field>
            <Field label="Strand">
              <input className={fieldClass} value={strand} onChange={(e) => setStrand(e.target.value)} disabled={busy} />
            </Field>
            <Field label="Sub-strand">
              <input className={fieldClass} value={substrand} onChange={(e) => setSubstrand(e.target.value)} disabled={busy} />
            </Field>
            <Field label="Selected strand coverage" hint="One per line using Strand: sub-strand. Every named strand stays a strand in the output.">
              <textarea className={fieldClass} rows={4} value={coverage} onChange={(e) => setCoverage(e.target.value)} disabled={busy} />
            </Field>
            <Field label="Term">
              <input className={fieldClass} value={term} onChange={(e) => setTerm(e.target.value)} disabled={busy} />
            </Field>
            <Field label="Weeks">
              <input className={fieldClass} value={weeks} onChange={(e) => setWeeks(e.target.value)} placeholder="e.g. 1-4" disabled={busy} />
            </Field>
          </div>

          <Field label="Extra instructions (optional)">
            <textarea
              className={fieldClass}
              rows={3}
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              placeholder="e.g. Focus on practical activities, include safety notes…"
              disabled={busy}
            />
          </Field>

          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={kenyanContext} onChange={(e) => setKenyanContext(e.target.checked)} disabled={busy} /> Use relevant Kenyan contexts</label>
            {draftKind === "revision" ? <label className="flex items-center gap-2"><input type="checkbox" checked={includeAnswers} onChange={(e) => setIncludeAnswers(e.target.checked)} disabled={busy} /> Include answer key</label> : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonClass("leaf")} disabled={busy || (engine === "chrome" && chromeStatus === "unavailable")}>
              {busy ? (streaming ? "Streaming…" : "Generating…") : "Generate with local AI"}
            </button>
            <button type="button" className={buttonClass("ghost")} disabled={busy} onClick={() => void unload()}>
              Unload model
            </button>
          </div>

          {progress ? <p className="text-sm font-medium text-leaf">{progress}</p> : null}
          {engine === "chrome" && chromeStatus === "unavailable" ? (
            <p className="text-sm text-clay">Chrome built-in AI is not available in this browser. Switch to WebLLM or Transformers.js.</p>
          ) : null}
        </form>
      </Panel>

      {output ? (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-2xl">Draft{streaming ? " (streaming)" : ""}</h2>
            <div className="flex gap-2">
              <button type="button" className={buttonClass("ghost")} onClick={() => void copyDraft()}>
                Copy
              </button>
              <button type="button" className={buttonClass("ghost")} onClick={downloadDraft}>
                Download .txt
              </button>
              <button type="button" className={buttonClass("ghost")} disabled={busy} onClick={() => void summarize()}>
                Add key points
              </button>
            </div>
          </div>
          <pre className="mt-3 max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg bg-paper p-4 text-sm leading-relaxed text-ink">{output}</pre>
          <p className="mt-3 text-xs text-ink/65">
            Review and edit before teaching. For full structured schemes with official columns, use the main Generate page (cloud AI).
          </p>
        </Panel>
      ) : null}
    </div>
  );
}
