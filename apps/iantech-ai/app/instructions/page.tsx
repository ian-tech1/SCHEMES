"use client";
import { useCallback, useEffect, useState } from "react";
import { BookOpenCheck, Pencil, Plus, Save, ShieldCheck, Trash2, X } from "lucide-react";

type Profile = {
  id: string; name: string; task_type: string; identity_text: string;
  system_instructions: string; style_text: string; response_format: string;
  language: string; subject_rules: string; curriculum_rules: string;
  document_rules: string; model: string; is_default: number;
};

const TASK_TYPES = [
  "general", "scheme-of-work", "lesson-plan", "lesson-notes", "exam", "cat",
  "revision-paper", "marking-scheme", "rubric", "observation-checklist",
  "progress-report", "report-comments", "teaching-record", "attendance-register",
  "remedial-plan", "learner-support-plan", "project", "timetable",
  "professional-development", "departmental-report", "meeting-minutes",
  "school-document",
];

const blank = {
  name: "", taskType: "general", identityText: "", systemInstructions: "",
  styleText: "", responseFormat: "markdown", language: "English",
  subjectRules: "", curriculumRules: "", documentRules: "",
  collectionIds: [] as string[], providerId: null as number | null,
  model: "", isDefault: false,
};
type Form = typeof blank;

export default function InstructionsPage() {
  const [items, setItems] = useState<Profile[]>([]);
  const [form, setForm] = useState<Form>(blank);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/profiles", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Administrator sign-in required.");
      setItems(data.data);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Profiles unavailable.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  function update(key: keyof Form, value: string | boolean) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function startEdit(profile: Profile) {
    setEditingId(profile.id);
    setForm({
      name: profile.name, taskType: profile.task_type,
      identityText: profile.identity_text, systemInstructions: profile.system_instructions,
      styleText: profile.style_text, responseFormat: profile.response_format,
      language: profile.language, subjectRules: profile.subject_rules,
      curriculumRules: profile.curriculum_rules, documentRules: profile.document_rules,
      collectionIds: [], providerId: null, model: profile.model || "",
      isDefault: Boolean(profile.is_default),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setMessage("");
    try {
      const response = await fetch(
        editingId ? `/api/admin/profiles/${editingId}` : "/api/admin/profiles",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(form),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Profile could not be saved.");
      setMessage(editingId ? "Instruction profile updated." : "Instruction profile saved.");
      setForm(blank);
      setEditingId(null);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Profile save failed.");
    } finally { setBusy(false); }
  }

  async function remove(profile: Profile) {
    if (!window.confirm(`Delete instruction profile "${profile.name}"?`)) return;
    const response = await fetch(`/api/admin/profiles/${profile.id}`, { method: "DELETE" });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setMessage(data.error?.message || "Delete failed.");
    } else {
      setMessage("Instruction profile deleted.");
      if (editingId === profile.id) { setEditingId(null); setForm(blank); }
      await load();
    }
  }

  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">BEHAVIOR &amp; OUTPUT CONTROL</div>
          <h1>Instruction profiles</h1>
          <p>Define reusable AI identity, voice, subject rules, curriculum limits and document formatting expectations. A default profile applies per document type; curriculum rules here never override the rule against inventing official curriculum references.</p>
        </div>
        <span className="pill"><ShieldCheck size={13} /> Admin controlled</span>
      </div>
      {message && <div className="alert" style={{ marginBottom: 14 }}>{message}</div>}
      <div className="dashboard-grid">
        <section className="card card-pad">
          <div className="card-title">
            <div><h2>{editingId ? "Edit profile" : "Create a profile"}</h2><p>Use explicit rules; output still needs subject-matter review.</p></div>
            {editingId
              ? <button className="btn btn-quiet" onClick={() => { setEditingId(null); setForm(blank); }}><X size={13} /> Cancel edit</button>
              : <Plus size={17} />}
          </div>
          <form className="stack" onSubmit={save}>
            <div className="form-grid">
              <div className="field"><label>Profile name</label>
                <input value={form.name} onChange={(e) => update("name", e.target.value)} required maxLength={140} /></div>
              <div className="field"><label>Task / document type</label>
                <select value={form.taskType} onChange={(e) => update("taskType", e.target.value)}>
                  {TASK_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
                </select></div>
            </div>
            <div className="form-grid">
              <div className="field"><label>AI identity and name</label>
                <textarea value={form.identityText} onChange={(e) => update("identityText", e.target.value)} placeholder="You are a careful educational planning assistant…" /></div>
              <div className="field"><label>System rules</label>
                <textarea value={form.systemInstructions} onChange={(e) => update("systemInstructions", e.target.value)} placeholder="Never invent official approvals; identify uncertain details…" /></div>
            </div>
            <div className="form-grid">
              <div className="field"><label>Style and voice</label>
                <textarea value={form.styleText} onChange={(e) => update("styleText", e.target.value)} /></div>
              <div className="field"><label>Subject rules</label>
                <textarea value={form.subjectRules} onChange={(e) => update("subjectRules", e.target.value)} /></div>
            </div>
            <div className="form-grid">
              <div className="field"><label>Curriculum rules</label>
                <textarea value={form.curriculumRules} onChange={(e) => update("curriculumRules", e.target.value)} placeholder="e.g. Ground outcomes only in teacher-supplied curriculum reference text…" /></div>
              <div className="field"><label>Document rules</label>
                <textarea value={form.documentRules} onChange={(e) => update("documentRules", e.target.value)} /></div>
            </div>
            <div className="form-grid">
              <div className="field"><label>Language</label>
                <input value={form.language} onChange={(e) => update("language", e.target.value)} /></div>
              <div className="field"><label>Response shape</label>
                <select value={form.responseFormat} onChange={(e) => update("responseFormat", e.target.value)}>
                  <option value="markdown">Markdown</option>
                  <option value="json">Structured JSON</option>
                </select></div>
            </div>
            <div className="field"><label>Preferred model (optional)</label>
              <input value={form.model} onChange={(e) => update("model", e.target.value)} maxLength={160} placeholder="Leave blank for provider default" /></div>
            <label style={{ display: "flex", gap: 9, alignItems: "center", fontSize: 12 }}>
              <input type="checkbox" checked={form.isDefault} onChange={(e) => update("isDefault", e.target.checked)} />
              Make this the default profile for its document type
            </label>
            <button className="btn btn-primary" disabled={busy}>
              <Save size={14} /> {busy ? "Saving…" : editingId ? "Save changes" : "Save profile"}
            </button>
          </form>
        </section>
        <section className="card card-pad">
          <div className="card-title"><div><h2>Saved profiles</h2><p>Your reusable controls for generation workflows.</p></div><BookOpenCheck size={17} /></div>
          {items.length ? items.map((profile) => (
            <div key={profile.id} className="list-row">
              <div className="row-main">
                <span className="row-icon"><BookOpenCheck size={15} /></span>
                <div>
                  <strong>{profile.name}</strong>
                  <small>{profile.task_type} · {profile.language} · {profile.response_format}{profile.model ? ` · ${profile.model}` : ""}</small>
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {Boolean(profile.is_default) && <span className="pill">Default</span>}
                <button className="btn btn-quiet" onClick={() => startEdit(profile)}><Pencil size={13} /> Edit</button>
                <button className="btn btn-quiet" onClick={() => remove(profile)}><Trash2 size={13} /> Delete</button>
              </div>
            </div>
          )) : (
            <div className="empty"><BookOpenCheck size={21} /><strong>No profiles yet</strong>
              <p>Create task-specific instructions to standardize tone and quality.</p></div>
          )}
        </section>
      </div>
    </div>
  );
}
