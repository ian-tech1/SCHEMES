import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { getDb, rows } from "@/lib/db";
import { digestBytes } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const MAX_BYTES = 10 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const data = await rows("SELECT d.id,d.collection_id,d.filename,d.mime_type,d.file_size,d.sha256,d.status,d.error_message,d.created_at,c.name AS collection_name FROM knowledge_documents d JOIN knowledge_collections c ON c.id=d.collection_id WHERE c.created_by=? ORDER BY d.created_at DESC", [user.userId]);
    return NextResponse.json({ data }, { headers: { "cache-control": "no-store" } });
  } catch { return jsonError("Knowledge files unavailable.", 503, "service_unavailable"); }
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  let connection: Awaited<ReturnType<ReturnType<typeof getDb>["getConnection"]>> | undefined;
  try {
    const form = await request.formData();
    const collectionId = z.string().uuid().parse(form.get("collectionId"));
    const file = form.get("file");
    if (!(file instanceof File)) return jsonError("Upload a file.", 400, "invalid_request");
    const [collection] = await rows<{ id: string }>("SELECT id FROM knowledge_collections WHERE id=? AND created_by=? LIMIT 1", [collectionId, user.userId]);
    if (!collection) return jsonError("Knowledge collection not found.", 404, "not_found");
    if (file.size < 1 || file.size > MAX_BYTES) throw new Error("File size must be between 1 byte and 10 MiB.");
    const extension = file.name.split(".").pop()?.toLowerCase() || "";
    if (!["pdf", "docx", "txt", "xlsx"].includes(extension)) throw new Error("Supported file types: PDF, DOCX, TXT, and XLSX.");
    const bytes = Buffer.from(await file.arrayBuffer());
    let text = "";
    if (extension === "txt") text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    else if (extension === "pdf") {
      const parser = (await import("pdf-parse")).default;
      text = (await parser(bytes)).text;
    } else if (extension === "docx") {
      const mammoth = await import("mammoth");
      text = (await mammoth.extractRawText({ buffer: bytes })).value;
    } else {
      const { default: ExcelJS } = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
      const lines: string[] = [];
      workbook.eachSheet((sheet) => {
        lines.push(`Sheet: ${sheet.name}`);
        sheet.eachRow({ includeEmpty: false }, (row) => {
          const values: string[] = [];
          row.eachCell({ includeEmpty: true }, (cell) => values.push(String(cell.text || cell.value || "")));
          lines.push(values.join(" | "));
        });
      });
      text = lines.join("\n");
    }
    text = text.replace(/\u0000/g, "").trim().slice(0, 250_000);
    if (!text) throw new Error("No readable text was found in this file.");
    const chunks: string[] = [];
    for (let start = 0; start < text.length;) {
      let end = Math.min(start + 1200, text.length);
      const cut = text.lastIndexOf("\n", end);
      if (end < text.length && cut > start + 500) end = cut;
      chunks.push(text.slice(start, end).trim());
      start = Math.max(start + 1, end - 120);
    }
    const id = randomUUID();
    connection = await getDb().getConnection();
    await connection.beginTransaction();
    await connection.execute("INSERT INTO knowledge_documents (id,collection_id,filename,mime_type,file_size,sha256,file_bytes,extracted_text,status,uploaded_by) VALUES (?,?,?,?,?,?,?,?, 'processing',?)", [id, collectionId, file.name.slice(0, 255), file.type || `application/${extension}`, bytes.length, digestBytes(bytes), bytes, text, user.userId]);
    for (let i = 0; i < chunks.length; i++) await connection.execute("INSERT INTO knowledge_chunks (document_id,chunk_index,chunk_text,token_estimate) VALUES (?,?,?,?)", [id, i, chunks[i], Math.ceil(chunks[i].length / 4)]);
    await connection.execute("UPDATE knowledge_documents SET status='ready' WHERE id=?", [id]);
    await connection.commit();
    await audit("knowledge.document_uploaded", user.userId, "document", id, { collectionId, filename: file.name, bytes: bytes.length, chunks: chunks.length });
    return NextResponse.json({ id, status: "ready", chunks: chunks.length }, { status: 201 });
  } catch (error) {
    if (connection) try { await connection.rollback(); } catch { /* Preserve original error. */ }
    return jsonError(error instanceof Error ? error.message : "File ingestion failed.", 400, "ingestion_failed");
  } finally { connection?.release(); }
}
