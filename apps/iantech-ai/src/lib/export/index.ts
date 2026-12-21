import { exportDocx } from "./docx";
import { exportPdf } from "./pdf";
import { exportPptx } from "./pptx";
import { exportCsv, exportMarkdown, exportText } from "./text";
import {
  EXPORT_CONTENT_TYPES, safeFileName,
  type ExportDocument, type ExportFormat,
} from "./types";
import { exportXlsx } from "./xlsx";

export * from "./types";

export async function exportDocument(
  doc: ExportDocument,
  format: ExportFormat,
): Promise<{ data: Buffer; contentType: string; fileName: string }> {
  let data: Buffer;
  switch (format) {
    case "docx": data = await exportDocx(doc); break;
    case "pdf": data = await exportPdf(doc); break;
    case "xlsx": data = await exportXlsx(doc); break;
    case "pptx": data = exportPptx(doc); break;
    case "md": data = exportMarkdown(doc); break;
    case "txt": data = exportText(doc); break;
    case "csv": data = exportCsv(doc); break;
  }
  return {
    data,
    contentType: EXPORT_CONTENT_TYPES[format],
    fileName: `${safeFileName(doc.title)}.${format}`,
  };
}
