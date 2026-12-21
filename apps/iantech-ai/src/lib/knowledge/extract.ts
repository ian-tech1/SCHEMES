import { normalizeExtractedText } from "@/lib/knowledge/chunk";
import { readZipEntries } from "@/lib/knowledge/zip";

/**
 * Text extraction for knowledge uploads.
 * Supported: PDF, DOCX, PPTX, XLSX, TXT, MD, CSV (<= 10 MiB enforced by the
 * upload route). PDF/DOCX/XLSX reuse the existing pdf-parse/mammoth/exceljs
 * dependencies; PPTX is read as ZIP + slide XML via node:zlib (see zip.ts)
 * because the project has no direct zip dependency. No OCR: scanned-image
 * PDFs with no text layer are rejected with an honest message.
 */
export const SUPPORTED_EXTENSIONS = ["pdf", "docx", "pptx", "xlsx", "txt", "md", "csv"] as const;
export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

export const MAX_EXTRACTED_CHARS = 250_000;

export function fileExtension(filename: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(filename.trim());
  return match ? match[1].toLowerCase() : "";
}

export function isSupportedExtension(extension: string): extension is SupportedExtension {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(extension);
}

function decodeText(bytes: Buffer): string {
  // Strip a UTF-8 BOM; reject binary masquerading as text.
  const body = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  return new TextDecoder("utf-8", { fatal: true }).decode(body);
}

/** Minimal RFC-4180-style CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

export function csvToText(text: string): string {
  const rows = parseCsv(text).slice(0, 5000);
  if (!rows.length) return "";
  const [header, ...body] = rows;
  const lines = [`Columns: ${header.map((value) => value.trim()).join(" | ")}`];
  for (const row of body) {
    lines.push(row.map((value, index) => {
      const label = header[index]?.trim();
      const valueText = value.trim();
      return label && valueText ? `${label}: ${valueText}` : valueText;
    }).filter(Boolean).join(" | "));
  }
  return lines.join("\n");
}

export function markdownToText(text: string): string {
  return text
    .replace(/```[a-z0-9_-]*\n([\s\S]*?)```/gi, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|\W)\*([^*\n]+)\*/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "- ")
    .replace(/^\|?[\s:|-]+\|[\s:|-]*$/gm, "");
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** Extract visible text from one PPTX slide/notes XML part, paragraph by paragraph. */
export function slideXmlToText(xml: string): string {
  const paragraphs: string[] = [];
  for (const paragraph of xml.split(/<a:p(?:\s[^>]*)?>/).slice(1)) {
    const runs = [...paragraph.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((match) => decodeXmlEntities(match[1]));
    const line = runs.join("").replace(/\s+/g, " ").trim();
    if (line) paragraphs.push(line);
  }
  if (!paragraphs.length) {
    const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((match) => decodeXmlEntities(match[1]).trim()).filter(Boolean);
    if (runs.length) paragraphs.push(runs.join(" "));
  }
  return paragraphs.join("\n");
}

export function pptxToText(bytes: Buffer): string {
  const entries = readZipEntries(bytes, {
    include: (name) => /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/.test(name),
  });
  const slideNumber = (name: string) => Number(/(\d+)\.xml$/.exec(name)?.[1] || 0);
  const slides = entries.filter((entry) => entry.name.startsWith("ppt/slides/"))
    .sort((a, b) => slideNumber(a.name) - slideNumber(b.name));
  const notes = new Map(entries.filter((entry) => entry.name.startsWith("ppt/notesSlides/"))
    .map((entry) => [slideNumber(entry.name), entry]));
  if (!slides.length) throw new Error("No slides were found in this PowerPoint file.");
  const parts: string[] = [];
  slides.forEach((slide, index) => {
    const text = slideXmlToText(slide.data.toString("utf8"));
    if (text) parts.push(`Slide ${index + 1}\n${text}`);
    const note = notes.get(slideNumber(slide.name));
    if (note) {
      const noteText = slideXmlToText(note.data.toString("utf8"));
      if (noteText) parts.push(`Slide ${index + 1} speaker notes\n${noteText}`);
    }
  });
  return parts.join("\n\n");
}

export async function extractText(filename: string, bytes: Buffer): Promise<{ text: string; format: SupportedExtension }> {
  const extension = fileExtension(filename);
  if (!isSupportedExtension(extension)) {
    throw new Error(`Supported file types: ${SUPPORTED_EXTENSIONS.map((item) => item.toUpperCase()).join(", ")}.`);
  }
  let text = "";
  if (extension === "txt") text = decodeText(bytes);
  else if (extension === "md") text = markdownToText(decodeText(bytes));
  else if (extension === "csv") text = csvToText(decodeText(bytes));
  else if (extension === "pptx") text = pptxToText(bytes);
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
        if (values.some((value) => value.trim())) lines.push(values.join(" | "));
      });
    });
    text = lines.join("\n");
  }
  text = normalizeExtractedText(text).slice(0, MAX_EXTRACTED_CHARS);
  if (!text) {
    throw new Error(extension === "pdf"
      ? "No readable text was found in this PDF. This looks like a scanned-image PDF. OCR is not bundled yet — upload a text-based PDF/DOCX, or OCR the file first and re-upload."
      : "No readable text was found in this file.");
  }
  return { text, format: extension };
}
