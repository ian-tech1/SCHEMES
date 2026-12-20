"use client";
import { useCallback, useEffect, useState } from "react";
import { Copy, FileText, Trash2 } from "lucide-react";

type Doc = { id: string; title: string; document_type: string; provider: string; model: string; created_at: string };

export default function DocumentsPage() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/documents", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Admin sign-in required.");
      setDocs(data.data);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Documents unavailable."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function remove(id: string) {
    if (!window.confirm("Delete this generated document permanently?")) return;
    const response = await fetch(`/api/admin/documents?id=${id}`, { method: "DELETE" });
    if (!response.ok) { const data = await response.json().catch(() => ({})); setMessage(data.error?.message || "Delete failed."); }
    else { setMessage("Document deleted."); await load(); }
  }

  return <div className="content">
    <div className="page-heading"><div><div className="eyebrow">GENERATED LIBRARY</div><h1>Documents</h1><p>Every document generated with your keys, newest first. Copy an ID to export it through the API in DOCX, PDF, XLSX, Markdown, TXT or CSV.</p></div><span className="pill"><FileText size={13} /> {docs.length} documents</span></div>
    {message && <div className="alert" style={{ marginBottom: 14 }}>{message}</div>}
    <section className="card card-pad"><div className="card-title"><div><h2>Your generated documents</h2><p>Export: <code>GET /api/v1/documents/{"{id}"}/export?format=docx</code> with a generate:documents key.</p></div></div>
      {docs.length ? docs.map((doc) => <div className="list-row" key={doc.id}><div className="row-main"><span className="row-icon"><FileText size={15} /></span><div><strong>{doc.title}</strong><small>{doc.document_type} · {doc.provider}/{doc.model} · {new Date(doc.created_at).toLocaleString()}</small><small><code>{doc.id}</code></small></div></div><div style={{ display: "flex", gap: 6 }}><button className="btn btn-quiet" onClick={() => navigator.clipboard.writeText(doc.id)}><Copy size={13} /> Copy ID</button><button className="btn btn-quiet" onClick={() => remove(doc.id)}><Trash2 size={13} /> Delete</button></div></div>)
        : <div className="empty"><FileText size={20} /><strong>No generated documents yet</strong><p>Generate one from the Playground or the API and it will appear here.</p></div>}
    </section>
  </div>;
}
