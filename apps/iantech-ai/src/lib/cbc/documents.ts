import { randomUUID } from "node:crypto";
import { execute, rows } from "@/lib/db";

/**
 * Document library store (slice C): search/filter/folders, versioning,
 * duplicate, edit-sections persistence and download history.
 *
 * Migration 0005 adds the supporting columns/tables. Every query here has a
 * pre-migration fallback so code can deploy ahead of the schema (the known
 * deploy risk in the audit): library reads/writes keep working on the 0001
 * schema, and version/download-history writes become best-effort no-ops
 * until 0005 is applied.
 */

export function isMissingSchemaError(error: unknown): boolean {
  const code = String((error as { code?: unknown })?.code || "");
  // 42P01 undefined_table, 42703 undefined_column (PostgreSQL).
  return code === "42P01" || code === "42703";
}

async function withSchemaFallback<T>(primary: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  try {
    return await primary();
  } catch (error) {
    if (isMissingSchemaError(error)) return fallback();
    throw error;
  }
}

export type DocumentRecord = {
  id: string;
  title: string;
  document_type: string;
  document_json: string | Record<string, unknown>;
  provider: string;
  model: string;
  created_at: string;
  updated_at?: string | null;
  version?: number | null;
  folder?: string | null;
  tags?: string | string[] | null;
  parent_document_id?: string | null;
};

export function parseDocumentJson(record: DocumentRecord): Record<string, unknown> {
  if (typeof record.document_json === "string") {
    try { return JSON.parse(record.document_json) as Record<string, unknown>; } catch { return {}; }
  }
  return record.document_json ?? {};
}

const FULL_COLUMNS =
  "id,title,document_type,document_json,provider,model,created_at,updated_at,version,folder,tags,parent_document_id";
const LEGACY_COLUMNS = "id,title,document_type,document_json,provider,model,created_at";

export async function getDocument(id: string, ownerId: string): Promise<DocumentRecord | null> {
  const found = await withSchemaFallback(
    () => rows<DocumentRecord>(`SELECT ${FULL_COLUMNS} FROM generated_documents WHERE id=? AND created_by=? LIMIT 1`, [id, ownerId]),
    () => rows<DocumentRecord>(`SELECT ${LEGACY_COLUMNS} FROM generated_documents WHERE id=? AND created_by=? LIMIT 1`, [id, ownerId]),
  );
  return found[0] ?? null;
}

export type ListDocumentsOptions = {
  q?: string;
  type?: string;
  folder?: string;
  tag?: string;
  limit?: number;
  offset?: number;
};

export async function listDocuments(ownerId: string, options: ListDocumentsOptions = {}) {
  const limit = Math.min(200, Math.max(1, Math.floor(options.limit ?? 50) || 50));
  const offset = Math.max(0, Math.floor(options.offset ?? 0) || 0);
  const build = (withNewColumns: boolean) => {
    const where = ["created_by=?"];
    const params: unknown[] = [ownerId];
    if (options.q?.trim()) {
      where.push("(title ILIKE ? OR document_type ILIKE ?)");
      const like = `%${options.q.trim().slice(0, 120)}%`;
      params.push(like, like);
    }
    if (options.type?.trim()) { where.push("document_type=?"); params.push(options.type.trim()); }
    if (withNewColumns && options.folder !== undefined) {
      if (options.folder === "") where.push("(folder IS NULL OR folder='')");
      else { where.push("folder=?"); params.push(options.folder.slice(0, 120)); }
    }
    if (withNewColumns && options.tag?.trim()) {
      where.push("tags @> ?::jsonb");
      params.push(JSON.stringify([options.tag.trim().slice(0, 40)]));
    }
    const columns = withNewColumns
      ? "id,title,document_type,provider,model,created_at,updated_at,version,folder,tags,parent_document_id"
      : "id,title,document_type,provider,model,created_at";
    return {
      sql: `SELECT ${columns} FROM generated_documents WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      params: [...params, limit, offset],
    };
  };
  const data = await withSchemaFallback(
    async () => { const q = build(true); return rows(q.sql, q.params); },
    async () => { const q = build(false); return rows(q.sql, q.params); },
  );
  const folders = await listFolders(ownerId).catch(() => [] as { folder: string; count: number }[]);
  return { data, folders, limit, offset };
}

export async function listFolders(ownerId: string): Promise<{ folder: string; count: number }[]> {
  try {
    const found = await rows<{ folder: string; count: number }>(
      "SELECT folder, COUNT(*)::int AS count FROM generated_documents WHERE created_by=? AND folder IS NOT NULL AND folder<>'' GROUP BY folder ORDER BY folder ASC",
      [ownerId],
    );
    return found.map((r) => ({ folder: r.folder, count: Number(r.count) }));
  } catch (error) {
    if (isMissingSchemaError(error)) return [];
    throw error;
  }
}

export async function insertDocument(input: {
  id?: string;
  title: string;
  documentType: string;
  document: Record<string, unknown>;
  provider: string;
  model: string;
  apiKeyId?: string | null;
  ownerId: string;
  folder?: string | null;
  tags?: string[];
  parentDocumentId?: string | null;
  source?: string;
}): Promise<string> {
  const id = input.id ?? randomUUID();
  const json = JSON.stringify(input.document);
  await withSchemaFallback(
    () => execute(
      "INSERT INTO generated_documents (id,title,document_type,document_json,provider,model,api_key_id,created_by,folder,tags,metadata_json,validation_json,version,parent_document_id,source,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,CURRENT_TIMESTAMP)",
      [
        id, input.title.slice(0, 240), input.documentType, json, input.provider, input.model,
        input.apiKeyId ?? null, input.ownerId, input.folder?.slice(0, 120) || null,
        JSON.stringify(input.tags ?? []),
        JSON.stringify((input.document.metadata as Record<string, unknown>) ?? {}),
        JSON.stringify((input.document.validation as Record<string, unknown>) ?? null),
        input.parentDocumentId ?? null, (input.source || "generated").slice(0, 40),
      ],
    ),
    () => execute(
      "INSERT INTO generated_documents (id,title,document_type,document_json,provider,model,api_key_id,created_by) VALUES (?,?,?,?,?,?,?,?)",
      [id, input.title.slice(0, 240), input.documentType, json, input.provider, input.model, input.apiKeyId ?? null, input.ownerId],
    ),
  );
  await snapshotVersion(id, 1, input.title, input.document, "Initial version", input.ownerId);
  return id;
}

/** Best-effort version snapshot; no-op until migration 0005 is applied. */
export async function snapshotVersion(
  documentId: string,
  version: number,
  title: string,
  document: Record<string, unknown>,
  changeNote: string,
  ownerId: string,
): Promise<boolean> {
  try {
    await execute(
      "INSERT INTO generated_document_versions (id,document_id,version,title,document_json,change_note,created_by) VALUES (?,?,?,?,?,?,?) ON CONFLICT (document_id,version) DO NOTHING",
      [randomUUID(), documentId, version, title.slice(0, 240), JSON.stringify(document), changeNote.slice(0, 500), ownerId],
    );
    return true;
  } catch (error) {
    if (isMissingSchemaError(error)) return false;
    throw error;
  }
}

export async function listVersions(documentId: string, ownerId: string) {
  try {
    return await rows(
      "SELECT v.version,v.title,v.change_note,v.created_at FROM generated_document_versions v JOIN generated_documents d ON d.id=v.document_id WHERE v.document_id=? AND d.created_by=? ORDER BY v.version DESC LIMIT 100",
      [documentId, ownerId],
    );
  } catch (error) {
    if (isMissingSchemaError(error)) return [];
    throw error;
  }
}

export async function getVersion(documentId: string, version: number, ownerId: string) {
  try {
    const found = await rows<{ version: number; title: string; document_json: string | Record<string, unknown> }>(
      "SELECT v.version,v.title,v.document_json FROM generated_document_versions v JOIN generated_documents d ON d.id=v.document_id WHERE v.document_id=? AND v.version=? AND d.created_by=? LIMIT 1",
      [documentId, version, ownerId],
    );
    return found[0] ?? null;
  } catch (error) {
    if (isMissingSchemaError(error)) return null;
    throw error;
  }
}

/**
 * Replace a document's content (edit sections / regenerate / restore),
 * bumping the version and snapshotting the new state. Returns new version.
 */
export async function updateDocumentContent(input: {
  id: string;
  ownerId: string;
  title: string;
  document: Record<string, unknown>;
  folder?: string | null;
  tags?: string[];
  changeNote: string;
}): Promise<number | null> {
  const current = await getDocument(input.id, input.ownerId);
  if (!current) return null;
  const nextVersion = Number(current.version ?? 1) + 1;
  const json = JSON.stringify(input.document);
  const updated = await withSchemaFallback(
    async () => {
      const sets = ["title=?", "document_json=?", "version=?", "updated_at=CURRENT_TIMESTAMP",
        "metadata_json=?", "validation_json=?"];
      const params: unknown[] = [
        input.title.slice(0, 240), json, nextVersion,
        JSON.stringify((input.document.metadata as Record<string, unknown>) ?? {}),
        JSON.stringify((input.document.validation as Record<string, unknown>) ?? null),
      ];
      if (input.folder !== undefined) { sets.push("folder=?"); params.push(input.folder?.slice(0, 120) || null); }
      if (input.tags !== undefined) { sets.push("tags=?"); params.push(JSON.stringify(input.tags)); }
      params.push(input.id, input.ownerId);
      const result = await execute(`UPDATE generated_documents SET ${sets.join(",")} WHERE id=? AND created_by=?`, params);
      return result.affectedRows;
    },
    async () => {
      const result = await execute(
        "UPDATE generated_documents SET title=?,document_json=? WHERE id=? AND created_by=?",
        [input.title.slice(0, 240), json, input.id, input.ownerId],
      );
      return result.affectedRows;
    },
  );
  if (!updated) return null;
  await snapshotVersion(input.id, nextVersion, input.title, input.document, input.changeNote, input.ownerId);
  return nextVersion;
}

export async function duplicateDocument(id: string, ownerId: string): Promise<string | null> {
  const source = await getDocument(id, ownerId);
  if (!source) return null;
  const document = parseDocumentJson(source);
  const title = `${source.title} (copy)`.slice(0, 240);
  document.title = title;
  const tags = Array.isArray(source.tags) ? source.tags : [];
  return insertDocument({
    title,
    documentType: source.document_type,
    document,
    provider: source.provider,
    model: source.model,
    ownerId,
    folder: source.folder ?? null,
    tags,
    parentDocumentId: source.id,
    source: "duplicate",
  });
}

export async function deleteDocument(id: string, ownerId: string): Promise<boolean> {
  const result = await execute("DELETE FROM generated_documents WHERE id=? AND created_by=?", [id, ownerId]);
  return Boolean(result.affectedRows);
}

/** Best-effort download-history record; no-op until migration 0005. */
export async function recordDownload(input: {
  documentId: string;
  title: string;
  format: string;
  ownerId: string;
  apiKeyId?: string | null;
  source: "api" | "session";
}): Promise<void> {
  try {
    await execute(
      "INSERT INTO document_downloads (id,document_id,title_snapshot,format,downloaded_by,api_key_id,source) VALUES (?,?,?,?,?,?,?)",
      [randomUUID(), input.documentId, input.title.slice(0, 240), input.format.slice(0, 16), input.ownerId, input.apiKeyId ?? null, input.source],
    );
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }
}

export async function listDownloads(ownerId: string, limit = 100) {
  try {
    return await rows(
      "SELECT id,document_id,title_snapshot,format,source,created_at FROM document_downloads WHERE downloaded_by=? ORDER BY created_at DESC LIMIT ?",
      [ownerId, Math.min(200, Math.max(1, limit))],
    );
  } catch (error) {
    if (isMissingSchemaError(error)) return [];
    throw error;
  }
}
