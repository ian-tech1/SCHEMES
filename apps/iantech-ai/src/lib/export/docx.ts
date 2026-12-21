import {
  AlignmentType, Document, Footer, Header, HeadingLevel, Packer, PageNumber,
  Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import { metadataLines, type ExportDocument } from "./types";

const TEAL = "147565";
const INK = "182524";
const MUTED = "62756E";

function bodyParagraphs(text: string): Paragraph[] {
  return text.split(/\n+/).filter((line) => line.trim()).map((line) => {
    const bullet = /^[-*•]\s+/.test(line.trim());
    return new Paragraph({
      text: line.trim().replace(/^[-*•]\s+/, ""),
      bullet: bullet ? { level: 0 } : undefined,
      spacing: { after: 120, line: 300 },
    });
  });
}

function table(rows: string[][]): Table {
  const width = Math.max(...rows.map((r) => r.length), 1);
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map((row, rowIndex) =>
      new TableRow({
        tableHeader: rowIndex === 0,
        children: Array.from({ length: width }, (_, colIndex) =>
          new TableCell({
            shading: rowIndex === 0
              ? { type: ShadingType.CLEAR, fill: TEAL }
              : rowIndex % 2 === 0
                ? { type: ShadingType.CLEAR, fill: "E8F6F0" }
                : undefined,
            children: [new Paragraph({
              children: [new TextRun({
                text: row[colIndex] ?? "",
                bold: rowIndex === 0,
                color: rowIndex === 0 ? "FFFFFF" : INK,
                size: 20,
              })],
              spacing: { after: 40, before: 40 },
            })],
          })),
      })),
  });
}

export async function exportDocx(doc: ExportDocument): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({
      children: [new TextRun({ text: doc.title, bold: true, color: INK, size: 40 })],
      spacing: { after: 160 },
    }),
  ];
  const meta = metadataLines(doc);
  if (meta.length) {
    children.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: meta.map(([label, value]) => new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, fill: "E8F6F0" },
            width: { size: 28, type: WidthType.PERCENTAGE },
            children: [new Paragraph({ children: [new TextRun({ text: label, bold: true, size: 20, color: INK })] })],
          }),
          new TableCell({
            width: { size: 72, type: WidthType.PERCENTAGE },
            children: [new Paragraph({ children: [new TextRun({ text: value, size: 20 })] })],
          }),
        ],
      })),
    }));
    children.push(new Paragraph({ spacing: { after: 120 } }));
  }
  if (doc.summary) {
    children.push(new Paragraph({
      children: [new TextRun({ text: doc.summary, italics: true, color: MUTED, size: 22 })],
      spacing: { after: 200 },
    }));
  }
  for (const section of doc.sections) {
    children.push(new Paragraph({
      text: section.heading,
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 280, after: 120 },
    }));
    children.push(...bodyParagraphs(section.content));
    if (section.rows?.length) {
      children.push(table(section.rows));
      children.push(new Paragraph({ spacing: { after: 120 } }));
    }
  }
  const noteBlock = (heading: string, notes: string[]) => {
    if (!notes.length) return;
    children.push(new Paragraph({ text: heading, heading: HeadingLevel.HEADING_1, spacing: { before: 280, after: 120 } }));
    for (const note of notes) children.push(new Paragraph({ text: note, bullet: { level: 0 }, spacing: { after: 80 } }));
  };
  noteBlock("Teacher to Confirm", doc.teacherConfirm);
  noteBlock("Sources", doc.sources.map((s) => `${s.title}: ${s.reference}`));
  noteBlock("Review Notes", doc.reviewNotes);
  children.push(new Paragraph({
    children: [new TextRun({ text: doc.disclaimer, italics: true, color: MUTED, size: 18 })],
    spacing: { before: 320 },
  }));

  const document = new Document({
    creator: "IAN TECH AI",
    title: doc.title,
    description: doc.summary,
    sections: [{
      properties: {
        page: { margin: { top: 1020, bottom: 1020, left: 1134, right: 1134 } },
      },
      headers: {
        default: new Header({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [new TextRun({ text: `${doc.title} · IAN TECH AI`, color: MUTED, size: 16 })],
          })],
        }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: "Page ", color: MUTED, size: 16 }),
              new TextRun({ children: [PageNumber.CURRENT], color: MUTED, size: 16 }),
              new TextRun({ text: " of ", color: MUTED, size: 16 }),
              new TextRun({ children: [PageNumber.TOTAL_PAGES], color: MUTED, size: 16 }),
            ],
          })],
        }),
      },
      children,
    }],
  });
  return Buffer.from(await Packer.toBuffer(document));
}
