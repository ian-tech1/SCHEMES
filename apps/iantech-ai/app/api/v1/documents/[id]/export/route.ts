import { NextRequest, NextResponse } from "next/server";
import { Document, Packer, Paragraph, HeadingLevel } from "docx";
import { z } from "zod";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { rows } from "@/lib/db";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
type Doc = { title: string; document_type: string; document_json: string | Record<string, unknown> };
type Section = { heading: string; content: string; rows?: string[][] };
type ExportDoc = { title: string; summary: string; sections: Section[]; sources: { title: string; reference: string }[]; reviewNotes: string[]; disclaimer: string };
const idSchema = z.string().uuid();

async function pdfBuffer(doc: ExportDoc) {
  const { default: PDFDocument } = await import("pdfkit");
  const pdf = new PDFDocument({ margin: 54, size: "A4", info: { Title: doc.title, Author: "IAN TECH AI" } });
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => { pdf.on("data", (chunk: Buffer) => chunks.push(chunk)); pdf.on("end", () => resolve(Buffer.concat(chunks))); pdf.on("error", reject); });
  pdf.fontSize(22).fillColor("#173b34").text(doc.title); pdf.moveDown(0.5); pdf.fontSize(10).fillColor("#62756e").text(doc.summary); pdf.moveDown();
  for (const section of doc.sections) { pdf.fontSize(15).fillColor("#173b34").text(section.heading); pdf.moveDown(0.25); pdf.fontSize(10).fillColor("#23332e").text(section.content, { lineGap: 3 }); if (section.rows?.length) { pdf.moveDown(0.3); for (const row of section.rows) pdf.text(row.join("  |  "), { lineGap: 2 }); } pdf.moveDown(); }
  if (doc.sources?.length) { pdf.fontSize(12).text("Sources"); for (const source of doc.sources) pdf.fontSize(9).text(`${source.title}: ${source.reference}`); }
  if (doc.reviewNotes?.length) { pdf.moveDown().fontSize(12).text("Review notes"); for (const note of doc.reviewNotes) pdf.fontSize(9).text(`Review note: ${note}`); }
  pdf.moveDown().fontSize(8).fillColor("#62756e").text(doc.disclaimer || "Draft; review before use."); pdf.end(); return finished;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) return jsonError("Invalid document ID.", 400, "invalid_request");
  const format = request.nextUrl.searchParams.get("format") || "docx";
  if (!["docx", "pdf", "xlsx"].includes(format)) return jsonError("Format must be docx, pdf, or xlsx.", 400, "invalid_request");
  const key = await authenticateApiKey(request, "generate:documents");
  if (key instanceof Response) return key;
  const endpoint = `/api/v1/documents/${id}/export`;
  try {
    const [record] = await rows<Doc>("SELECT title,document_type,document_json FROM generated_documents WHERE id=? AND api_key_id=? LIMIT 1", [id, key.id]);
    if (!record) {
      await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint, success: false, errorCode: "not_found" });
      return jsonError("Document not found for this API key.", 404, "not_found", { "x-request-id": key.requestId });
    }
    const doc = (typeof record.document_json === "string" ? JSON.parse(record.document_json) : record.document_json) as ExportDoc;
    let data: Buffer; let contentType: string;
    if (format === "docx") {
      const paragraphs = [new Paragraph({ text: doc.title, heading: HeadingLevel.TITLE }), new Paragraph(doc.summary), ...doc.sections.flatMap((section) => [new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_1 }), new Paragraph(section.content), ...(section.rows || []).map((row) => new Paragraph(row.join("  |  ")))]), ...(doc.sources?.length ? [new Paragraph({ text: "Sources", heading: HeadingLevel.HEADING_1 })] : []), ...(doc.sources || []).map((source) => new Paragraph(`${source.title}: ${source.reference}`)), ...(doc.reviewNotes || []).map((note) => new Paragraph(`Review note: ${note}`)), new Paragraph(doc.disclaimer || "Draft; review before use.")];
      data = Buffer.from(await Packer.toBuffer(new Document({ sections: [{ children: paragraphs }] })));
      contentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    } else if (format === "pdf") {
      data = await pdfBuffer(doc); contentType = "application/pdf";
    } else {
      const { default: ExcelJS } = await import("exceljs");
      const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Document"); sheet.columns = [{ width: 28 }, { width: 100 }];
      sheet.addRow(["Title", doc.title]); sheet.addRow(["Summary", doc.summary]);
      for (const section of doc.sections) { sheet.addRow([]); sheet.addRow([section.heading]); sheet.addRow([section.content]); for (const row of section.rows || []) sheet.addRow(row); }
      if (doc.sources?.length) { sheet.addRow([]); sheet.addRow(["Sources"]); for (const source of doc.sources) sheet.addRow([source.title, source.reference]); }
      if (doc.reviewNotes?.length) { sheet.addRow([]); sheet.addRow(["Review notes"]); for (const note of doc.reviewNotes) sheet.addRow([note]); }
      sheet.addRow([]); sheet.addRow(["Disclaimer", doc.disclaimer || "Draft; review before use."]); sheet.getRow(1).font = { bold: true, size: 16, color: { argb: "FF173B34" } };
      data = Buffer.from(await workbook.xlsx.writeBuffer()); contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    }
    await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint, success: true });
    const safeName = (doc.title || record.title).normalize("NFKD").replace(/[^\w -]/g, "").trim().replace(/\s+/g, "-").slice(0, 100) || "document";
    return new NextResponse(new Uint8Array(data), { headers: { "content-type": contentType, "content-disposition": `attachment; filename="${safeName}.${format}"`, "cache-control": "no-store", "x-request-id": key.requestId } });
  } catch (error) {
    try { await recordUsage({ requestId: key.requestId, keyId: key.id, userId: key.createdBy, endpoint, success: false, errorCode: "export_failed" }); } catch { /* Preserve the export failure. */ }
    return jsonError(error instanceof Error ? error.message : "Document export failed.", 500, "export_failed", { "x-request-id": key.requestId });
  }
}
