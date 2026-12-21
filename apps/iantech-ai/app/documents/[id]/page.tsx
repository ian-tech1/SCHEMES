"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowDown, ArrowUp, Copy, Eye, History, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { DownloadButtons } from "../document-ui";

type Section = { heading: string; content: string; rows?: string[][] };
type Version = { version: number; title: string; change_note: string; created_at: string };
type Doc = {
  id: string; title: string; documentType: string; summary: string; sections: Section[];
  reviewNotes: string[]; teacherConfirm: string[]; disclaimer: string;
  metadata: Record<string, unknown>; validation: {
    valid: boolean;
    errors: { code: string; message: string }[];
    warnings: { code: string; message: string }[];
    repairs: string[];
  } | null;
  version: number; folder: string | null; tags: string[]; versions: Version[];
  provider: string; model: string; updatedAt: string;
};

const rowsToText = (rows?: string[][]) => (rows ?? []).map((r) => r.join("\t")).join("\n");
const textToRows = (text: string) =>
  text.trim() ? text.split("\n").map((line) => line.split("\t")) : undefined;

export default function DocumentEditorPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [doc, setDoc] = useState<Doc | null>(null);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [folder, setFolder] = useState("");
  const [tags, setTags] = useState("");
  const [sections, setSections] = useState<Section[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(true);
  const [regenInstruction, setRegenInstruction] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/documents/${id}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Document unavailable.");
      setDoc(data);
      setTitle(data.title);
      setSummary(data.summary || "");
      setFolder(data.folder || "");
      setTags((data.tags || []).join(", "));
      setSections(data.sections || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Document unavailable.");
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/admin/documents/${id}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title, summary, sections,
          folder: folder || null,
          tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
          changeNote: "Edited in document editor",
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Save failed.");
      setMessage(`Saved as version ${data.version}.`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Save failed.");
    } finally { setBusy(false); }
  }

  async function duplicate() {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/documents/${id}/duplicate`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Duplicate failed.");
      window.location.href = `/documents/${data.id}`;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Duplicate failed.");
      setBusy(false);
    }
  }

  async function regenerate(index: number) {
    const instruction = (regenInstruction[index] || "").trim();
    if (instruction.length < 3) { setMessage("Describe how this section should change first."); return; }
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/admin/documents/${id}/regenerate-section`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ sectionIndex: index, instruction }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Regeneration failed.");
      setMessage(`Section regenerated and saved as version ${data.version}.`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Regeneration failed.");
    } finally { setBusy(false); }
  }

  async function restore(version: number) {
    if (!window.confirm(`Restore version ${version}? It becomes a new version; history is kept.`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/documents/${id}/versions`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ version }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Restore failed.");
      setMessage(`Restored version ${version} as version ${data.version}.`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Restore failed.");
    } finally { setBusy(false); }
  }

  const updateSection = (index: number, patch: Partial<Section>) =>
    setSections((current) => current.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const move = (index: number, delta: number) =>
    setSections((current) => {
      const next = [...current];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  if (!doc) {
    return <div className="content">{message
      ? <div className="alert alert-error">{message} <Link href="/documents">Back to library</Link></div>
      : <p>Loading document…</p>}</div>;
  }

  const validation = doc.validation;
  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">{doc.documentType} · VERSION {doc.version}</div>
          <h1>{doc.title}</h1>
          <p>{doc.provider}/{doc.model} · Updated {new Date(doc.updatedAt).toLocaleString()}</p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button className="btn btn-quiet" onClick={() => setPreview((v) => !v)}><Eye size={13} /> {preview ? "Hide preview" : "Show preview"}</button>
          <button className="btn btn-quiet" disabled={busy} onClick={duplicate}><Copy size={13} /> Duplicate</button>
          <button className="btn btn-primary" disabled={busy} onClick={save}><Save size={13} /> {busy ? "Working…" : "Save new version"}</button>
        </div>
      </div>
      {message && <div className="alert" style={{ marginBottom: 14 }}>{message}</div>}

      <section className="card card-pad" style={{ marginBottom: 15 }}>
        <div className="card-title"><div><h2>Download</h2><p>Session-authed export with headers, footers and page numbers.</p></div></div>
        <DownloadButtons id={doc.id} />
        {validation && (
          <div style={{ marginTop: 14, fontSize: 12, lineHeight: 1.6 }}>
            <strong>Structural validation: {validation.valid ? "passed" : "needs attention"}</strong>
            {validation.errors.map((e) => <div key={e.code + e.message} style={{ color: "var(--danger)" }}>• {e.message}</div>)}
            {validation.warnings.map((w) => <div key={w.code + w.message} style={{ color: "var(--muted)" }}>• {w.message}</div>)}
            {validation.repairs.map((r) => <div key={r} style={{ color: "var(--muted)" }}>Repair: {r}</div>)}
          </div>
        )}
        {doc.teacherConfirm.length > 0 && (
          <div className="alert" style={{ marginTop: 12 }}>
            <strong>Teacher to confirm:</strong>
            {doc.teacherConfirm.map((note) => <div key={note}>• {note}</div>)}
          </div>
        )}
      </section>

      <div className="dashboard-grid">
        <div className="stack">
          <section className="card card-pad">
            <div className="stack">
              <div className="field"><label>Title</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={240} /></div>
              <div className="field"><label>Summary</label>
                <textarea value={summary} onChange={(e) => setSummary(e.target.value)} style={{ minHeight: 70 }} /></div>
              <div className="form-grid">
                <div className="field"><label>Folder</label>
                  <input value={folder} onChange={(e) => setFolder(e.target.value)} maxLength={120} placeholder="Unfiled" /></div>
                <div className="field"><label>Tags (comma separated)</label>
                  <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="grade-5, term-1" /></div>
              </div>
            </div>
          </section>

          {sections.map((section, index) => (
            <section className="card card-pad" key={index}>
              <div className="card-title">
                <div><h2>Section {index + 1}</h2></div>
                <div style={{ display: "flex", gap: 4 }}>
                  <button className="btn btn-quiet" onClick={() => move(index, -1)} aria-label="Move up"><ArrowUp size={13} /></button>
                  <button className="btn btn-quiet" onClick={() => move(index, 1)} aria-label="Move down"><ArrowDown size={13} /></button>
                  <button className="btn btn-quiet" onClick={() => setSections((c) => c.filter((_, i) => i !== index))} aria-label="Remove section"><Trash2 size={13} /></button>
                </div>
              </div>
              <div className="stack">
                <div className="field"><label>Heading</label>
                  <input value={section.heading} onChange={(e) => updateSection(index, { heading: e.target.value })} maxLength={300} /></div>
                <div className="field"><label>Content</label>
                  <textarea value={section.content} onChange={(e) => updateSection(index, { content: e.target.value })} style={{ minHeight: 140 }} /></div>
                <div className="field"><label>Table rows (one row per line, columns separated by Tab; first row is the header)</label>
                  <textarea
                    value={rowsToText(section.rows)}
                    onChange={(e) => updateSection(index, { rows: textToRows(e.target.value) })}
                    style={{ minHeight: 90, fontFamily: "'DM Mono',monospace", fontSize: 11 }}
                    placeholder={"Week\tLesson\tTopic"}
                  /></div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    style={{ flex: 1, border: "1px solid #d9e3dd", borderRadius: 9, padding: "9px 11px" }}
                    value={regenInstruction[index] || ""}
                    onChange={(e) => setRegenInstruction((c) => ({ ...c, [index]: e.target.value }))}
                    placeholder="Regenerate this section: e.g. make questions harder, add differentiation…"
                  />
                  <button className="btn btn-accent" disabled={busy} onClick={() => regenerate(index)}>
                    <Sparkles size={13} /> Regenerate
                  </button>
                </div>
              </div>
            </section>
          ))}
          <button className="btn btn-quiet" onClick={() => setSections((c) => [...c, { heading: "New Section", content: "" }])}>
            <Plus size={13} /> Add section
          </button>
        </div>

        <div className="stack">
          {preview && (
            <section className="card card-pad">
              <div className="card-title"><div><h2>Preview</h2><p>How the document reads (exports add print formatting).</p></div><Eye size={17} /></div>
              <h2 style={{ fontSize: 20 }}>{title}</h2>
              {summary && <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>{summary}</p>}
              {sections.map((section, index) => (
                <div key={index} style={{ marginTop: 16 }}>
                  <h3 style={{ color: "var(--teal)", marginBottom: 6 }}>{section.heading}</h3>
                  {section.content && <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.65, fontSize: 13 }}>{section.content}</p>}
                  {section.rows && section.rows.length > 0 && (
                    <div className="table-wrap"><table>
                      <tbody>
                        {section.rows.map((row, rowIndex) => (
                          <tr key={rowIndex}>
                            {row.map((cell, cellIndex) => rowIndex === 0
                              ? <th key={cellIndex}>{cell}</th>
                              : <td key={cellIndex}>{cell}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table></div>
                  )}
                </div>
              ))}
              {doc.disclaimer && <p style={{ color: "var(--muted)", fontSize: 11, marginTop: 18, fontStyle: "italic" }}>{doc.disclaimer}</p>}
            </section>
          )}

          <section className="card card-pad">
            <div className="card-title"><div><h2>Version history</h2><p>Every save, regeneration and restore is kept.</p></div><History size={17} /></div>
            {doc.versions.length ? doc.versions.map((v) => (
              <div className="list-row" key={v.version}>
                <div className="row-main"><div>
                  <strong>Version {v.version}{v.version === doc.version ? " (current)" : ""}</strong>
                  <small>{v.change_note || "Saved"} · {new Date(v.created_at).toLocaleString()}</small>
                </div></div>
                {v.version !== doc.version && (
                  <button className="btn btn-quiet" disabled={busy} onClick={() => restore(v.version)}>Restore</button>
                )}
              </div>
            )) : <p style={{ color: "var(--muted)", fontSize: 12 }}>No version snapshots yet (requires migration 0005).</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
