"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Copy, FilePlus2, FileText, FolderOpen, Pencil, Search, Trash2 } from "lucide-react";
import { DownloadButtons, fetchDocumentTypes, type DocumentTypeOption, type LibraryDocument } from "./document-ui";

type Folder = { folder: string; count: number };
type Download = { id: string; document_id: string; title_snapshot: string; format: string; source: string; created_at: string };

export default function DocumentsPage() {
  const [docs, setDocs] = useState<LibraryDocument[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [types, setTypes] = useState<DocumentTypeOption[]>([]);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState("scheme-of-work");
  const [newFolder, setNewFolder] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (q.trim()) params.set("q", q.trim());
      if (type) params.set("type", type);
      if (folder !== null) params.set("folder", folder);
      const response = await fetch(`/api/admin/documents?${params}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Admin sign-in required.");
      setDocs(data.data);
      setFolders(data.folders || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Documents unavailable.");
    }
  }, [q, type, folder]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void fetchDocumentTypes().then(setTypes); }, []);
  useEffect(() => {
    fetch("/api/admin/documents/downloads", { cache: "no-store" })
      .then(async (r) => (r.ok ? (await r.json()).data : []))
      .then(setDownloads)
      .catch(() => setDownloads([]));
  }, []);

  async function act(action: () => Promise<Response>, success: string) {
    setBusy(true);
    try {
      const response = await action();
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message || "Action failed.");
      setMessage(success);
      await load();
      return data;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Action failed.");
      return null;
    } finally { setBusy(false); }
  }

  async function createBlank(event: React.FormEvent) {
    event.preventDefault();
    const data = await act(
      () => fetch("/api/admin/documents", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: newTitle, documentType: newType, folder: newFolder || null }),
      }),
      "Document created. Open it to edit sections.",
    );
    if (data?.id) window.location.href = `/documents/${data.id}`;
  }

  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">CBC DOCUMENT LIBRARY</div>
          <h1>Documents</h1>
          <p>Search, organise in folders, edit sections, version, duplicate and download schemes, lesson plans, exams and every other CBC document — no API key needed.</p>
        </div>
        <span className="pill"><FileText size={13} /> {docs.length} documents</span>
      </div>
      {message && <div className="alert" style={{ marginBottom: 14 }}>{message}</div>}

      <section className="card card-pad" style={{ marginBottom: 15 }}>
        <div className="card-title"><div><h2>Find documents</h2><p>Filter by title, type or folder.</p></div><Search size={17} /></div>
        <div className="form-grid">
          <div className="field"><label>Search</label>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title or type…" /></div>
          <div className="field"><label>Document type</label>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select></div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
          <button className={folder === null ? "btn btn-primary" : "btn btn-quiet"} onClick={() => setFolder(null)}>
            <FolderOpen size={13} /> All folders
          </button>
          <button className={folder === "" ? "btn btn-primary" : "btn btn-quiet"} onClick={() => setFolder("")}>Unfiled</button>
          {folders.map((f) => (
            <button key={f.folder} className={folder === f.folder ? "btn btn-primary" : "btn btn-quiet"} onClick={() => setFolder(f.folder)}>
              <FolderOpen size={13} /> {f.folder} ({f.count})
            </button>
          ))}
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="card card-pad">
          <div className="card-title"><div><h2>Your documents</h2><p>Open to preview and edit sections, or download directly.</p></div></div>
          {docs.length ? docs.map((doc) => (
            <div className="list-row" key={doc.id} style={{ alignItems: "flex-start" }}>
              <div className="row-main">
                <span className="row-icon"><FileText size={15} /></span>
                <div>
                  <strong>{doc.title}</strong>
                  <small>
                    {doc.document_type} · v{doc.version ?? 1}
                    {doc.folder ? ` · ${doc.folder}` : ""} · {doc.provider}/{doc.model} ·{" "}
                    {new Date(doc.updated_at || doc.created_at).toLocaleString()}
                  </small>
                  <div style={{ marginTop: 8 }}><DownloadButtons id={doc.id} compact /></div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                <Link className="btn btn-primary" href={`/documents/${doc.id}`}><Pencil size={13} /> Open / Edit</Link>
                <button className="btn btn-quiet" disabled={busy}
                  onClick={() => act(() => fetch(`/api/admin/documents/${doc.id}/duplicate`, { method: "POST" }), "Document duplicated.")}>
                  <Copy size={13} /> Duplicate
                </button>
                <button className="btn btn-quiet" disabled={busy}
                  onClick={() => { if (window.confirm("Delete this document and its versions permanently?")) void act(() => fetch(`/api/admin/documents?id=${doc.id}`, { method: "DELETE" }), "Document deleted."); }}>
                  <Trash2 size={13} /> Delete
                </button>
              </div>
            </div>
          )) : (
            <div className="empty"><FileText size={20} /><strong>No documents match</strong>
              <p>Generate one from the Playground/API, or create a blank document with the required CBC sections.</p></div>
          )}
        </section>

        <div className="stack">
          <section className="card card-pad">
            <div className="card-title"><div><h2>New blank document</h2><p>Starts with the required sections for the type.</p></div><FilePlus2 size={17} /></div>
            <form className="stack" onSubmit={createBlank}>
              <div className="field"><label>Title</label>
                <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} required maxLength={240} placeholder="Grade 5 Mathematics — Term 1 Scheme" /></div>
              <div className="field"><label>Document type</label>
                <select value={newType} onChange={(e) => setNewType(e.target.value)}>
                  {(types.length ? types : [{ id: "scheme-of-work", label: "Scheme of Work", category: "planning" }]).map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select></div>
              <div className="field"><label>Folder (optional)</label>
                <input value={newFolder} onChange={(e) => setNewFolder(e.target.value)} maxLength={120} placeholder="e.g. Grade 5 / Term 1" /></div>
              <button className="btn btn-primary" disabled={busy}><FilePlus2 size={14} /> Create and edit</button>
            </form>
          </section>

          <section className="card card-pad">
            <div className="card-title"><div><h2>Download history</h2><p>Most recent exports (API and editor).</p></div></div>
            {downloads.length ? downloads.slice(0, 12).map((d) => (
              <div className="list-row" key={d.id}>
                <div className="row-main"><div>
                  <strong>{d.title_snapshot || d.document_id}</strong>
                  <small>{d.format.toUpperCase()} · {d.source} · {new Date(d.created_at).toLocaleString()}</small>
                </div></div>
              </div>
            )) : <p style={{ color: "var(--muted)", fontSize: 12 }}>No downloads recorded yet.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
