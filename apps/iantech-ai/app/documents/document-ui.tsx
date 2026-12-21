"use client";
import { Download } from "lucide-react";

export const DOWNLOAD_FORMATS = ["docx", "pdf", "xlsx", "pptx", "md", "txt", "csv"] as const;

export type LibraryDocument = {
  id: string; title: string; document_type: string; provider: string; model: string;
  created_at: string; updated_at?: string; version?: number; folder?: string | null;
  tags?: string[] | string;
};

export type DocumentTypeOption = { id: string; label: string; category: string };

/** Session-authed download buttons (admin export route, no API key needed). */
export function DownloadButtons({ id, compact = false }: { id: string; compact?: boolean }) {
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
      {DOWNLOAD_FORMATS.map((format) => (
        <a
          key={format}
          className="btn btn-quiet"
          style={compact ? { minHeight: 30, padding: "0 8px", fontSize: 11 } : undefined}
          href={`/api/admin/documents/${id}/export?format=${format}`}
          download
        >
          <Download size={12} /> {format.toUpperCase()}
        </a>
      ))}
    </span>
  );
}

export async function fetchDocumentTypes(): Promise<DocumentTypeOption[]> {
  try {
    const response = await fetch("/api/v1/education/types", { cache: "force-cache" });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data.data) ? data.data : [];
  } catch {
    return [];
  }
}
