import { metadataLines, type ExportDocument } from "./types";

/** XLSX export: cover sheet + one sheet per table section, print-ready. */
export async function exportXlsx(doc: ExportDocument): Promise<Buffer> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "IAN TECH AI";
  workbook.title = doc.title;

  const headerFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF147565" } };
  const bandFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFE8F6F0" } };
  const thinBorder = {
    top: { style: "thin" as const, color: { argb: "FFC9D8D0" } },
    bottom: { style: "thin" as const, color: { argb: "FFC9D8D0" } },
    left: { style: "thin" as const, color: { argb: "FFC9D8D0" } },
    right: { style: "thin" as const, color: { argb: "FFC9D8D0" } },
  };

  const setupSheet = (sheet: import("exceljs").Worksheet) => {
    sheet.pageSetup = { orientation: "landscape", fitToPage: true, paperSize: 9 };
    sheet.pageSetup.fitToWidth = 1;
    sheet.pageSetup.fitToHeight = 0;
    sheet.headerFooter = {
      oddHeader: `&C${doc.title} · IAN TECH AI`,
      oddFooter: "&CPage &P of &N",
    };
  };

  const writeTable = (sheet: import("exceljs").Worksheet, rows: string[][]) => {
    const cols = Math.max(...rows.map((r) => r.length), 1);
    rows.forEach((row, rowIndex) => {
      const excelRow = sheet.addRow(Array.from({ length: cols }, (_, i) => row[i] ?? ""));
      excelRow.eachCell((cell) => {
        cell.alignment = { wrapText: true, vertical: "top" };
        cell.border = thinBorder;
        if (rowIndex === 0) {
          cell.fill = headerFill;
          cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
        } else {
          cell.font = { size: 10 };
          if (rowIndex % 2 === 0) cell.fill = bandFill;
        }
      });
    });
    for (let i = 0; i < cols; i++) {
      const longest = Math.max(...rows.map((r) => String(r[i] ?? "").length), 10);
      sheet.getColumn(i + 1).width = Math.min(46, Math.max(13, longest * 0.95));
    }
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols } };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.pageSetup.printTitlesRow = "1:1";
  };

  // Cover / document sheet.
  const cover = workbook.addWorksheet("Document");
  setupSheet(cover);
  cover.columns = [{ width: 30 }, { width: 95 }];
  const titleRow = cover.addRow([doc.title]);
  titleRow.font = { bold: true, size: 16, color: { argb: "FF173B34" } };
  cover.mergeCells(1, 1, 1, 2);
  for (const [label, value] of metadataLines(doc)) {
    const row = cover.addRow([label, value]);
    row.getCell(1).font = { bold: true, size: 10 };
    row.getCell(1).fill = bandFill;
    row.eachCell((cell) => { cell.alignment = { wrapText: true, vertical: "top" }; cell.border = thinBorder; });
  }
  if (doc.summary) {
    cover.addRow([]);
    const row = cover.addRow(["Summary", doc.summary]);
    row.getCell(1).font = { bold: true, size: 10 };
    row.eachCell((cell) => { cell.alignment = { wrapText: true, vertical: "top" }; });
  }
  for (const section of doc.sections) {
    cover.addRow([]);
    const heading = cover.addRow([section.heading]);
    heading.font = { bold: true, size: 12, color: { argb: "FF147565" } };
    if (section.content) {
      const row = cover.addRow([section.content]);
      cover.mergeCells(row.number, 1, row.number, 2);
      row.getCell(1).alignment = { wrapText: true, vertical: "top" };
      row.height = Math.min(180, Math.max(30, Math.ceil(section.content.length / 110) * 15));
    }
    if (section.rows?.length) {
      for (const row of section.rows) {
        const excelRow = cover.addRow(row);
        excelRow.eachCell((cell) => { cell.alignment = { wrapText: true, vertical: "top" }; cell.border = thinBorder; cell.font = { size: 10 }; });
      }
    }
  }
  const noteBlock = (heading: string, notes: string[]) => {
    if (!notes.length) return;
    cover.addRow([]);
    cover.addRow([heading]).font = { bold: true, size: 12, color: { argb: "FF147565" } };
    for (const note of notes) cover.addRow([note]);
  };
  noteBlock("Teacher to Confirm", doc.teacherConfirm);
  noteBlock("Sources", doc.sources.map((s) => `${s.title}: ${s.reference}`));
  noteBlock("Review Notes", doc.reviewNotes);
  cover.addRow([]);
  cover.addRow(["Disclaimer", doc.disclaimer]).getCell(1).font = { bold: true, italic: true, size: 9 };

  // Dedicated sheet per table section (registers, schemes, timetables…).
  const usedNames = new Set(["Document"]);
  for (const section of doc.sections) {
    if (!section.rows?.length || section.rows.length < 2) continue;
    let name = section.heading.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 28) || "Table";
    let suffix = 2;
    while (usedNames.has(name)) name = `${name.slice(0, 25)} ${suffix++}`;
    usedNames.add(name);
    const sheet = workbook.addWorksheet(name);
    setupSheet(sheet);
    writeTable(sheet, section.rows);
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
