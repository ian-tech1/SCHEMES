"use client";

import { useCallback, useEffect, useState } from "react";
import { FilePlus2, Library, RefreshCw, Search, Trash2, Upload } from "lucide-react";

type Collection = {
  id: string; name: string; description: string;
  allowed_tasks: string | string[]; documents: number; stored_bytes: number;
  visibility: string; is_owner: boolean; can_manage: boolean;
  owner_email?: string;
  shared_with: { userId: string; email: string; displayName: string }[];
};
type KnowledgeDocument = {
  id: string; collection_id: string; filename: string; status: string;
  file_size: number; created_at: string; collection_name: string;
  chunk_count: number; embedded_chunks: number; embedding_model: string;
};
type Stats = {
  scope: string; collections: number; sharedCollections: number; documents: number;
  chunks: number; embeddedChunks: number; storedBytes: number; extractedChars: number;
  byFormat: { format: string; documents: number; bytes: number }[];
};
type SearchResult = {
  reference: string; collectionName: string; text: string; score: number;
  semanticScore: number | null; retrieval: string;
};

const TASKS = ["general", "scheme", "lesson-plan", "notes", "revision", "examination", "marking-scheme", "report", "school-document"];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function KnowledgePage() {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [docs, setDocs] = useState<KnowledgeDocument[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [allowed, setAllowed] = useState<string[]>(["general"]);
  const [visibility, setVisibility] = useState<"private" | "shared">("private");
  const [sharedWith, setSharedWith] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [retrieval, setRetrieval] = useState("");

  const notify = (text: string, error = false) => { setMessage(text); setIsError(error); };

  const load = useCallback(async () => {
    try {
      const [collectionsResponse, documentsResponse, statsResponse] = await Promise.all([
        fetch("/api/admin/knowledge/collections", { cache: "no-store" }),
        fetch("/api/admin/knowledge/documents", { cache: "no-store" }),
        fetch("/api/admin/knowledge/stats", { cache: "no-store" }),
      ]);
      const [collectionsData, documentsData, statsData] = await Promise.all([
        collectionsResponse.json(), documentsResponse.json(), statsResponse.json(),
      ]);
      if (!collectionsResponse.ok) throw new Error(collectionsData.error?.message || "Sign-in required.");
      setCollections(collectionsData.data || []);
      setDocs(documentsData.data || []);
      if (statsResponse.ok) setStats(statsData.data);
      setCollectionId((current) => current || collectionsData.data?.find((item: Collection) => item.can_manage)?.id || "");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Knowledge service unavailable.", true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin/knowledge/collections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name, description, allowedTasks: allowed, visibility,
          sharedWith: sharedWith.split(/[,\n]/).map((item) => item.trim()).filter(Boolean),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Collection creation failed.");
      setName(""); setDescription(""); setSharedWith("");
      notify(visibility === "shared"
        ? "Collection created and shared with everyone (read-only)."
        : "Collection created (private).");
      await load();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Collection failed.", true);
    } finally { setBusy(false); }
  }

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    if (!file || !collectionId) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("collectionId", collectionId);
      form.set("file", file);
      if (force) form.set("force", "true");
      const response = await fetch("/api/admin/knowledge/documents", { method: "POST", body: form });
      const data = await response.json();
      if (response.status === 409 && data.duplicate) {
        notify(`${data.error.message} Tick "index another copy" to force it.`, true);
        return;
      }
      if (!response.ok) throw new Error(data.error?.message || "Upload failed.");
      notify(`${file.name}: ${data.chunks} chunks indexed (${data.retrieval} retrieval${data.embeddingModel ? `, embeddings via ${data.embeddingModel}` : ", no embedding model configured"}).`);
      setFile(null); setForce(false);
      await load();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Upload failed.", true);
    } finally { setBusy(false); }
  }

  async function patchCollection(collection: Collection, patch: Record<string, unknown>, success: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/knowledge/collections/${collection.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Update failed.");
      notify(success);
      await load();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Update failed.", true);
    } finally { setBusy(false); }
  }

  async function deleteCollection(collection: Collection) {
    if (!window.confirm(`Delete collection "${collection.name}" and all its documents? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/knowledge/collections/${collection.id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Delete failed.");
      notify("Collection deleted.");
      await load();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Delete failed.", true);
    } finally { setBusy(false); }
  }

  async function documentAction(document: KnowledgeDocument, action: "delete" | "reindex") {
    if (action === "delete" && !window.confirm(`Delete "${document.filename}" from the knowledge base?`)) return;
    setBusy(true);
    try {
      const response = action === "delete"
        ? await fetch(`/api/admin/knowledge/documents/${document.id}`, { method: "DELETE" })
        : await fetch(`/api/admin/knowledge/documents/${document.id}/reindex`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || `${action} failed.`);
      notify(action === "delete"
        ? "Document deleted."
        : `${document.filename} reindexed: ${data.chunks} chunks (${data.retrieval} retrieval).`);
      await load();
    } catch (error) {
      notify(error instanceof Error ? error.message : `${action} failed.`, true);
    } finally { setBusy(false); }
  }

  async function search(event: React.FormEvent) {
    event.preventDefault();
    const ids = collections.map((collection) => collection.id).slice(0, 10);
    if (!ids.length || !query.trim()) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/knowledge/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query, collectionIds: ids, taskType: "general", limit: 6 }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Search failed.");
      setResults(data.data || []);
      setRetrieval(data.retrieval || "lexical");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Search failed.", true);
    } finally { setBusy(false); }
  }

  const manageable = collections.filter((collection) => collection.can_manage);

  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">PRIVATE SOURCE LIBRARY · RAG</div>
          <h1>Knowledge base</h1>
          <p>
            Index source documents once, then ground chat and document generation in them with citations.
            Retrieval is hybrid (embeddings + lexical) when an embedding model is configured, lexical otherwise.
            A <code>general</code> collection matches every task.
          </p>
        </div>
        <span className="pill"><Library size={13} /> Private by default</span>
      </div>

      {message && <div className={`alert ${isError ? "alert-error" : "alert-success"}`} style={{ marginBottom: 14 }}>{message}</div>}

      {stats && (
        <div className="stats-grid" style={{ marginBottom: 15 }}>
          <section className="card stat-card"><div className="stat-label">Collections</div><div className="stat-value">{stats.collections}</div><div className="stat-note">{stats.sharedCollections} shared · scope: {stats.scope}</div></section>
          <section className="card stat-card"><div className="stat-label">Documents</div><div className="stat-value">{stats.documents}</div><div className="stat-note">{stats.byFormat.map((item) => `${item.format.toUpperCase()} ${item.documents}`).join(" · ") || "none yet"}</div></section>
          <section className="card stat-card"><div className="stat-label">Chunks</div><div className="stat-value">{stats.chunks}</div><div className="stat-note">{stats.embeddedChunks} with embeddings</div></section>
          <section className="card stat-card"><div className="stat-label">Stored</div><div className="stat-value">{formatBytes(Number(stats.storedBytes))}</div><div className="stat-note">{Number(stats.extractedChars).toLocaleString()} extracted characters</div></section>
        </div>
      )}

      <div className="dashboard-grid">
        <section className="card card-pad">
          <div className="card-title"><div><h2>New collection</h2><p>Set allowed tasks and who may read it.</p></div><FilePlus2 size={17} /></div>
          <form className="stack" onSubmit={create}>
            <div className="field"><label htmlFor="kb-name">Collection name</label>
              <input id="kb-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={160} /></div>
            <div className="field"><label htmlFor="kb-description">Description</label>
              <textarea id="kb-description" value={description} onChange={(event) => setDescription(event.target.value)} /></div>
            <div className="field"><label>Allowed generation tasks</label>
              <div className="form-grid">
                {TASKS.map((task) => (
                  <label key={task} className="check-row">
                    <input type="checkbox" checked={allowed.includes(task)}
                      onChange={(event) => setAllowed((value) => event.target.checked ? [...value, task] : value.filter((item) => item !== task))} />
                    {task}
                  </label>
                ))}
              </div>
              <span className="field-help">Including <code>general</code> lets every task use this collection.</span>
            </div>
            <div className="field"><label htmlFor="kb-visibility">Sharing</label>
              <select id="kb-visibility" value={visibility} onChange={(event) => setVisibility(event.target.value as "private" | "shared")}>
                <option value="private">Private — only me (plus people below)</option>
                <option value="shared">Shared — everyone signed in can read (admins)</option>
              </select>
            </div>
            <div className="field"><label htmlFor="kb-shared">Share with specific users (emails, comma-separated)</label>
              <input id="kb-shared" value={sharedWith} onChange={(event) => setSharedWith(event.target.value)} placeholder="teacher@school.example" /></div>
            <button className="btn btn-primary" disabled={busy || !name || !allowed.length}>Create collection</button>
          </form>
        </section>

        <section className="card card-pad">
          <div className="card-title"><div><h2>Upload source file</h2><p>PDF, DOCX, PPTX, XLSX, TXT, MD, CSV · maximum 10 MiB · duplicates detected by content hash.</p></div><Upload size={17} /></div>
          <form className="stack" onSubmit={upload}>
            <div className="field"><label htmlFor="kb-collection">Destination collection</label>
              <select id="kb-collection" value={collectionId} onChange={(event) => setCollectionId(event.target.value)} required>
                <option value="">Select collection…</option>
                {manageable.map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}
              </select>
              {!manageable.length && <span className="field-help">Create a collection first — shared collections are read-only.</span>}
            </div>
            <div className="field"><label htmlFor="kb-file">Source file</label>
              <input id="kb-file" type="file" accept=".pdf,.docx,.pptx,.xlsx,.txt,.md,.csv"
                onChange={(event) => setFile(event.target.files?.[0] || null)} required />
              <span className="field-help">File bytes and extracted text stay in the app database and are never publicly served. Scanned PDFs need OCR first.</span>
            </div>
            <label className="check-row">
              <input type="checkbox" checked={force} onChange={(event) => setForce(event.target.checked)} />
              Index another copy even if this exact file already exists in the collection
            </label>
            <button className="btn btn-primary" disabled={busy || !file || !collectionId}>
              <Upload size={14} />{busy ? "Extracting and indexing…" : "Upload and index"}
            </button>
          </form>
        </section>
      </div>

      <section className="card card-pad" style={{ marginTop: 15 }}>
        <div className="card-title">
          <div><h2>Retrieval tester</h2><p>Preview the cited chunks a grounded answer would receive from your readable collections.</p></div>
          {results && <span className="pill">{retrieval} retrieval</span>}
        </div>
        <form className="toolbar" onSubmit={search}>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="kb-query">Question or keywords</label>
            <input id="kb-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. fractions assessment rubric" required />
          </div>
          <button className="btn btn-primary" disabled={busy || !collections.length}><Search size={14} />Search</button>
        </form>
        {results !== null && (results.length ? results.map((result, index) => (
          <div className="list-row" key={`${result.reference}-${index}`}>
            <div className="row-main" style={{ alignItems: "flex-start" }}>
              <span className="pill">[{index + 1}]</span>
              <div>
                <strong>{result.reference}</strong>
                <small>{result.collectionName} · score {result.score.toFixed(3)}{result.semanticScore !== null ? ` · semantic ${result.semanticScore.toFixed(3)}` : ""} · {result.retrieval}</small>
                <small style={{ whiteSpace: "normal", lineHeight: 1.6 }}>{result.text.slice(0, 420)}{result.text.length > 420 ? "…" : ""}</small>
              </div>
            </div>
          </div>
        )) : <div className="empty"><Search size={20} /><strong>No matching chunks</strong><p>Try different keywords, or check the collection task allowlist.</p></div>)}
      </section>

      <div className="dashboard-grid">
        <section className="card card-pad">
          <div className="card-title"><div><h2>Collections</h2><p>Yours, shared with you, and (for admins) everything.</p></div></div>
          {collections.length ? collections.map((collection) => (
            <div className="list-row" key={collection.id}>
              <div className="row-main">
                <span className="row-icon"><Library size={15} /></span>
                <div>
                  <strong>{collection.name}</strong>
                  <small>
                    {collection.description || "No description"} · {collection.documents} files · {formatBytes(Number(collection.stored_bytes))}
                    {!collection.is_owner && collection.owner_email ? ` · owner ${collection.owner_email}` : ""}
                  </small>
                  <small>
                    <span className={`pill ${collection.visibility === "shared" ? "" : "pill-muted"}`}>{collection.visibility}</span>{" "}
                    {collection.shared_with.length > 0 && <span className="pill pill-muted">shared with {collection.shared_with.length}</span>}{" "}
                    <code>{collection.id}</code>
                  </small>
                </div>
              </div>
              <div className="inline-actions">
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => navigator.clipboard.writeText(collection.id)}>Copy ID</button>
                {collection.can_manage && (
                  <>
                    <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
                      onClick={() => patchCollection(collection, { visibility: collection.visibility === "shared" ? "private" : "shared" },
                        collection.visibility === "shared" ? "Collection is now private." : "Collection shared with everyone (read-only).")}>
                      {collection.visibility === "shared" ? "Make private" : "Share"}
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => deleteCollection(collection)}>
                      <Trash2 size={13} />Delete
                    </button>
                  </>
                )}
              </div>
            </div>
          )) : <div className="empty"><Library size={20} /><strong>No collections yet</strong><p>Create a collection to organize source material.</p></div>}
        </section>

        <section className="card card-pad">
          <div className="card-title"><div><h2>Indexed documents</h2><p>Reindex after configuring an embedding model to upgrade lexical chunks.</p></div></div>
          {docs.length ? docs.map((document) => (
            <div className="list-row" key={document.id}>
              <div className="row-main">
                <span className="row-icon"><FilePlus2 size={14} /></span>
                <div>
                  <strong>{document.filename}</strong>
                  <small>
                    {document.collection_name} · {formatBytes(Number(document.file_size))} · {document.chunk_count} chunks
                    {document.embedded_chunks ? ` · ${document.embedded_chunks} embedded (${document.embedding_model})` : " · lexical only"}
                  </small>
                </div>
              </div>
              <div className="inline-actions">
                <span className={`pill ${document.status === "ready" ? "" : "pill-warn"}`}>{document.status}</span>
                <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => documentAction(document, "reindex")}>
                  <RefreshCw size={13} />Reindex
                </button>
                <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => documentAction(document, "delete")}>
                  <Trash2 size={13} />Delete
                </button>
              </div>
            </div>
          )) : <div className="empty"><Upload size={20} /><strong>No indexed sources</strong><p>Uploaded source files will appear here.</p></div>}
        </section>
      </div>
    </div>
  );
}
