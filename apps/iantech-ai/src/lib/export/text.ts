import { metadataLines, type ExportDocument } from "./types";

function mdTable(rows: string[][]): string[] {
  if (!rows.length) return [];
  const esc = (cell: string) => cell.replace(/\|/g, "\\|").replace(/\n/g, "<br>");
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(Math.max(0, width - r.length)).fill("")];
  return [
    `| ${pad(rows[0]).map(esc).join(" | ")} |`,
    `| ${Array(width).fill("---").join(" | ")} |`,
    ...rows.slice(1).map((r) => `| ${pad(r).map(esc).join(" | ")} |`),
  ];
}

export function exportMarkdown(doc: ExportDocument): Buffer {
  const lines: string[] = [`# ${doc.title}`, ""];
  for (const [label, value] of metadataLines(doc)) lines.push(`- **${label}:** ${value}`);
  if (doc.summary) lines.push("", doc.summary);
  for (const section of doc.sections) {
    lines.push("", `## ${section.heading}`, "");
    if (section.content) lines.push(section.content);
    if (section.rows?.length) lines.push("", ...mdTable(section.rows));
  }
  if (doc.teacherConfirm.length) {
    lines.push("", "## Teacher to Confirm", "", ...doc.teacherConfirm.map((n) => `- ${n}`));
  }
  if (doc.sources.length) {
    lines.push("", "## Sources", "", ...doc.sources.map((s) => `- ${s.title}: ${s.reference}`));
  }
  if (doc.reviewNotes.length) {
    lines.push("", "## Review Notes", "", ...doc.reviewNotes.map((n) => `- ${n}`));
  }
  lines.push("", "---", "", `_${doc.disclaimer}_`);
  return Buffer.from(lines.join("\n"), "utf8");
}

export function exportText(doc: ExportDocument): Buffer {
  const lines: string[] = [doc.title, "=".repeat(Math.min(doc.title.length, 72)), ""];
  for (const [label, value] of metadataLines(doc)) lines.push(`${label}: ${value}`);
  if (doc.summary) lines.push("", doc.summary);
  for (const section of doc.sections) {
    lines.push("", section.heading, "-".repeat(Math.min(section.heading.length, 72)), "");
    if (section.content) lines.push(section.content);
    if (section.rows?.length) {
      lines.push("");
      for (const row of section.rows) lines.push(row.join("\t"));
    }
  }
  if (doc.teacherConfirm.length) lines.push("", "Teacher to Confirm", ...doc.teacherConfirm.map((n) => `- ${n}`));
  if (doc.sources.length) lines.push("", "Sources", ...doc.sources.map((s) => `- ${s.title}: ${s.reference}`));
  if (doc.reviewNotes.length) lines.push("", "Review Notes", ...doc.reviewNotes.map((n) => `- ${n}`));
  lines.push("", doc.disclaimer);
  return Buffer.from(lines.join("\n"), "utf8");
}

export function exportCsv(doc: ExportDocument): Buffer {
  const esc = (value: string) => `"${String(value).replace(/"/g, '""')}"`;
  const lines: string[] = [["section", "content"].map(esc).join(",")];
  lines.push([doc.title, doc.summary].map(esc).join(","));
  for (const [label, value] of metadataLines(doc)) lines.push([label, value].map(esc).join(","));
  for (const section of doc.sections) {
    lines.push([section.heading, section.content].map(esc).join(","));
    for (const row of section.rows ?? []) lines.push(row.map(esc).join(","));
  }
  for (const note of doc.teacherConfirm) lines.push(["Teacher to Confirm", note].map(esc).join(","));
  for (const source of doc.sources) lines.push(["Source", `${source.title}: ${source.reference}`].map(esc).join(","));
  for (const note of doc.reviewNotes) lines.push(["Review Note", note].map(esc).join(","));
  lines.push(["Disclaimer", doc.disclaimer].map(esc).join(","));
  return Buffer.from(lines.join("\r\n"), "utf8");
}
