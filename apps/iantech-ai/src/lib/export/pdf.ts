import { metadataLines, type ExportDocument } from "./types";

/**
 * PDF export with real drawn tables (borders, shaded header row repeated on
 * page breaks), running header and "Page X of Y" footer.
 */
export async function exportPdf(doc: ExportDocument): Promise<Buffer> {
  const { default: PDFDocument } = await import("pdfkit");
  const pdf = new PDFDocument({
    margin: 54, size: "A4", bufferPages: true,
    info: { Title: doc.title, Author: "IAN TECH AI", Subject: doc.documentType },
  });
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
  });

  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const bottom = () => pdf.page.height - pdf.page.margins.bottom - 18;
  const INK = "#182524";
  const TEAL = "#147565";
  const MUTED = "#62756e";

  const ensureSpace = (needed: number) => {
    if (pdf.y + needed > bottom()) pdf.addPage();
  };

  // Title + metadata table.
  pdf.font("Helvetica-Bold").fontSize(22).fillColor(INK).text(doc.title, left, pdf.y, { width });
  pdf.moveDown(0.6);
  const meta = metadataLines(doc);
  if (meta.length) drawTable(meta, [0.3, 0.7], false);
  if (doc.summary) {
    pdf.moveDown(0.4);
    pdf.font("Helvetica-Oblique").fontSize(10.5).fillColor(MUTED).text(doc.summary, left, pdf.y, { width, lineGap: 3 });
  }

  for (const section of doc.sections) {
    ensureSpace(70);
    pdf.moveDown(0.9);
    pdf.font("Helvetica-Bold").fontSize(15).fillColor(TEAL).text(section.heading, left, pdf.y, { width });
    pdf.moveDown(0.3);
    if (section.content.trim()) {
      pdf.font("Helvetica").fontSize(10.5).fillColor(INK);
      for (const para of section.content.split(/\n+/).filter((p) => p.trim())) {
        ensureSpace(28);
        pdf.text(para.trim(), left, pdf.y, { width, lineGap: 3, paragraphGap: 4 });
      }
    }
    if (section.rows?.length) {
      pdf.moveDown(0.4);
      drawTable(section.rows, undefined, true);
    }
  }

  const noteBlock = (heading: string, notes: string[]) => {
    if (!notes.length) return;
    ensureSpace(60);
    pdf.moveDown(0.9);
    pdf.font("Helvetica-Bold").fontSize(13).fillColor(TEAL).text(heading, left, pdf.y, { width });
    pdf.moveDown(0.25);
    pdf.font("Helvetica").fontSize(10).fillColor(INK);
    for (const note of notes) {
      ensureSpace(24);
      pdf.text(`•  ${note}`, left + 8, pdf.y, { width: width - 8, lineGap: 2, paragraphGap: 3 });
    }
  };
  noteBlock("Teacher to Confirm", doc.teacherConfirm);
  noteBlock("Sources", doc.sources.map((s) => `${s.title}: ${s.reference}`));
  noteBlock("Review Notes", doc.reviewNotes);

  pdf.moveDown(1);
  ensureSpace(30);
  pdf.font("Helvetica-Oblique").fontSize(8.5).fillColor(MUTED).text(doc.disclaimer, left, pdf.y, { width, lineGap: 2 });

  // Header/footer on every page.
  const range = pdf.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    pdf.switchToPage(i);
    pdf.font("Helvetica").fontSize(8).fillColor(MUTED)
      .text(`${doc.title} · IAN TECH AI`, left, 28, { width, align: "right", lineBreak: false });
    pdf.font("Helvetica").fontSize(8).fillColor(MUTED)
      .text(`Page ${i - range.start + 1} of ${range.count}`, left, pdf.page.height - 38, { width, align: "center", lineBreak: false });
  }
  pdf.end();
  return finished;

  function drawTable(rows: string[][], fractions: number[] | undefined, headerRow: boolean) {
    const cols = Math.max(...rows.map((r) => r.length), 1);
    const colWidths = fractions && fractions.length === cols
      ? fractions.map((f) => f * width)
      : columnWidths(rows, cols, width);
    const padding = 5;
    const fontSize = cols > 6 ? 8 : cols > 4 ? 8.5 : 9.5;

    const rowHeight = (row: string[], bold: boolean) => {
      pdf.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(fontSize);
      let max = 0;
      row.forEach((cell, i) => {
        const h = pdf.heightOfString(String(cell ?? ""), { width: colWidths[i] - padding * 2, lineGap: 1 });
        max = Math.max(max, h);
      });
      return max + padding * 2;
    };

    const drawRow = (row: string[], rowIndex: number) => {
      const isHeader = headerRow && rowIndex === 0;
      const height = rowHeight(row, isHeader);
      if (pdf.y + height > bottom()) {
        pdf.addPage();
        if (headerRow && rowIndex > 0) drawRow(rows[0], 0); // repeat header
      }
      const y = pdf.y;
      let x = left;
      row.forEach((cell, i) => {
        const w = colWidths[i];
        if (isHeader) pdf.rect(x, y, w, height).fill(TEAL);
        else if (rowIndex % 2 === 0) pdf.rect(x, y, w, height).fill("#e8f6f0");
        pdf.rect(x, y, w, height).strokeColor("#c9d8d0").lineWidth(0.5).stroke();
        pdf.font(isHeader ? "Helvetica-Bold" : "Helvetica").fontSize(fontSize)
          .fillColor(isHeader ? "#ffffff" : INK)
          .text(String(cell ?? ""), x + padding, y + padding, { width: w - padding * 2, lineGap: 1 });
        x += w;
      });
      // Pad short rows.
      for (let i = row.length; i < cols; i++) {
        pdf.rect(x, y, colWidths[i], height).strokeColor("#c9d8d0").lineWidth(0.5).stroke();
        x += colWidths[i];
      }
      pdf.y = y + height;
      pdf.x = left;
    };

    rows.forEach((row, i) => drawRow(row, i));
    pdf.x = left;
  }

  function columnWidths(rows: string[][], cols: number, totalWidth: number): number[] {
    // Weight columns by longest cell content, clamped so none starves.
    const weights = Array.from({ length: cols }, (_, i) => {
      const longest = Math.max(...rows.map((r) => String(r[i] ?? "").length), 4);
      return Math.min(42, Math.max(8, longest));
    });
    const sum = weights.reduce((a, b) => a + b, 0);
    return weights.map((w) => (w / sum) * totalWidth);
  }
}
