import { metadataLines, type ExportDocument } from "./types";
import { createZip, type ZipEntry } from "./zip";

/**
 * Dependency-free PPTX (OOXML) writer. No pptxgenjs is present in the
 * dependency tree and slice C must not add dependencies, so slides are
 * emitted as DrawingML XML and packaged with the local ZIP writer.
 * Layout: 13.33×7.5in (16:9), title slide, overview slide, one or more
 * slides per section, real DrawingML tables for section rows, closing
 * review/disclaimer slide. Slide numbers in the footer of content slides.
 */

const EMU = 914400;
const SLIDE_W = Math.round(13.333 * EMU);
const SLIDE_H = Math.round(7.5 * EMU);
const INK = "182524";
const TEAL = "147565";
const MUTED = "687A75";
const PAPER = "F5F7F3";
const MINT = "B7F078";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;")
    // Strip XML-1.0-invalid control characters.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

type Para = { text: string; size?: number; bold?: boolean; color?: string; bullet?: boolean; spaceBefore?: number };

function paragraphXml(para: Para): string {
  const size = Math.round((para.size ?? 18) * 100);
  const bullet = para.bullet ? `<a:buFont typeface="Arial"/><a:buChar char="•"/>` : "<a:buNone/>";
  const indent = para.bullet ? ` marL="228600" indent="-228600"` : "";
  return `<a:p><a:pPr${indent} spcBef="${Math.round((para.spaceBefore ?? 6) * 100)}">${bullet}</a:pPr>` +
    `<a:r><a:rPr lang="en-GB" sz="${size}"${para.bold ? ' b="1"' : ""}>` +
    `<a:solidFill><a:srgbClr val="${para.color ?? INK}"/></a:solidFill>` +
    `<a:latin typeface="Calibri"/></a:rPr><a:t>${esc(para.text)}</a:t></a:r></a:p>`;
}

function textBoxXml(id: number, name: string, x: number, y: number, cx: number, cy: number, paras: Para[]): string {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${Math.round(x * EMU)}" y="${Math.round(y * EMU)}"/>` +
    `<a:ext cx="${Math.round(cx * EMU)}" cy="${Math.round(cy * EMU)}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>` +
    paras.map(paragraphXml).join("") + `</p:txBody></p:sp>`;
}

function tableXml(id: number, rows: string[][], x: number, y: number, widthIn: number): string {
  const cols = Math.max(...rows.map((r) => r.length), 1);
  const colWidth = Math.round((widthIn * EMU) / cols);
  const rowHeight = Math.round(0.42 * EMU);
  const grid = Array.from({ length: cols }, () => `<a:gridCol w="${colWidth}"/>`).join("");
  const body = rows.map((row, rowIndex) => {
    const cells = Array.from({ length: cols }, (_, colIndex) => {
      const text = row[colIndex] ?? "";
      const header = rowIndex === 0;
      const fill = header
        ? `<a:solidFill><a:srgbClr val="${TEAL}"/></a:solidFill>`
        : rowIndex % 2 === 0
          ? `<a:solidFill><a:srgbClr val="E8F6F0"/></a:solidFill>`
          : `<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>`;
      return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>` +
        paragraphXml({ text, size: header ? 12 : 11, bold: header, color: header ? "FFFFFF" : INK, spaceBefore: 0 }) +
        `</a:txBody><a:tcPr marL="68580" marR="68580" marT="27432" marB="27432">${fill}</a:tcPr></a:tc>`;
    }).join("");
    return `<a:tr h="${rowHeight}">${cells}</a:tr>`;
  }).join("");
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/>` +
    `<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${Math.round(x * EMU)}" y="${Math.round(y * EMU)}"/>` +
    `<a:ext cx="${colWidth * cols}" cy="${rowHeight * rows.length}"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
    `<a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5940675A-B579-460E-94D1-54222C63F5DA}</a:tableStyleId></a:tblPr>` +
    `<a:tblGrid>${grid}</a:tblGrid>${body}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

function slideXml(shapes: string[], background = PAPER): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
    `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${background}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
    `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
    shapes.join("") + `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

function chunkLines(text: string, maxChars: number): string[] {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const line of lines.length ? lines : [text]) {
    if (current && current.length + line.length > maxChars) { chunks.push(current); current = line; }
    else current = current ? `${current}\n${line}` : line;
    while (current.length > maxChars * 1.6) {
      chunks.push(current.slice(0, maxChars));
      current = current.slice(maxChars);
    }
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [""];
}

export function exportPptx(doc: ExportDocument): Buffer {
  const slides: string[] = [];

  // Title slide.
  slides.push(slideXml([
    textBoxXml(2, "Title", 0.7, 1.7, 11.9, 2.2, [
      { text: doc.title, size: 40, bold: true, color: INK },
      ...(doc.summary ? [{ text: doc.summary, size: 18, color: MUTED, spaceBefore: 14 }] : []),
    ]),
    textBoxXml(3, "Meta", 0.7, 5.6, 11.9, 1.2,
      metadataLines(doc).slice(0, 6).map(([label, value]) => ({ text: `${label}: ${value}`, size: 13, color: TEAL, spaceBefore: 2 }))),
  ]));

  const contentSlide = (heading: string, paras: Para[], table?: string[][]) => {
    const slideNumber = slides.length + 1;
    const shapes = [
      textBoxXml(2, "Heading", 0.6, 0.35, 12.1, 0.9, [{ text: heading, size: 28, bold: true, color: TEAL }]),
    ];
    if (paras.length) shapes.push(textBoxXml(3, "Body", 0.6, 1.25, 12.1, table ? 2.2 : 5.6, paras));
    if (table?.length) shapes.push(tableXml(4, table, 0.6, paras.length ? 3.4 : 1.35, 12.1));
    shapes.push(textBoxXml(5, "Footer", 0.6, 7.05, 12.1, 0.35, [
      { text: `${doc.title}  ·  IAN TECH AI  ·  ${slideNumber}`, size: 10, color: MUTED },
    ]));
    slides.push(slideXml(shapes, "FFFFFF"));
  };

  for (const section of doc.sections) {
    const chunks = section.content ? chunkLines(section.content, 1100) : [];
    const rowChunks: string[][][] = [];
    if (section.rows?.length) {
      const [header, ...data] = section.rows;
      for (let i = 0; i < Math.max(data.length, 1); i += 9) {
        rowChunks.push([header, ...data.slice(i, i + 9)]);
      }
    }
    if (!chunks.length && !rowChunks.length) {
      contentSlide(section.heading, [{ text: "(No content)", size: 16, color: MUTED }]);
      continue;
    }
    chunks.forEach((chunk, index) => {
      const paras = chunk.split("\n").filter(Boolean).map((line) => ({
        text: line.replace(/^[-*•]\s*/, ""), size: 17, bullet: /^[-*•]/.test(line) || chunk.includes("\n"),
      }));
      contentSlide(index ? `${section.heading} (continued)` : section.heading, paras,
        index === chunks.length - 1 && rowChunks.length === 1 && chunk.length < 350 ? rowChunks[0] : undefined);
    });
    if (!(chunks.length && rowChunks.length === 1 && chunks[chunks.length - 1].length < 350)) {
      rowChunks.forEach((rows, index) => {
        contentSlide(index ? `${section.heading} — table (continued)` : `${section.heading} — table`, [], rows);
      });
    }
  }

  const closing: Para[] = [];
  for (const note of doc.teacherConfirm) closing.push({ text: note, size: 15, bullet: true, color: "805519" });
  for (const note of doc.reviewNotes) closing.push({ text: note, size: 15, bullet: true });
  for (const source of doc.sources) closing.push({ text: `${source.title}: ${source.reference}`, size: 13, bullet: true, color: MUTED });
  closing.push({ text: doc.disclaimer, size: 12, color: MUTED, spaceBefore: 16 });
  contentSlide("Review Before Use", closing);

  const slideCount = slides.length;
  const rels = (items: [string, string, string][]) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join("") +
    `</Relationships>`;
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

  const entries: ZipEntry[] = [];
  const add = (name: string, content: string) => entries.push({ name, data: Buffer.from(content, "utf8") });

  add("[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>` +
    `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>` +
    `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>` +
    `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>` +
    slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("") +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`);

  add("_rels/.rels", rels([
    ["rId1", `${R}/officeDocument`, "ppt/presentation.xml"],
    ["rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"],
    ["rId3", `${R}/extended-properties`, "docProps/app.xml"],
  ]));

  add("ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
    `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
    `<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("")}</p:sldIdLst>` +
    `<p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  add("ppt/_rels/presentation.xml.rels", rels([
    ["rId1", `${R}/slideMaster`, "slideMasters/slideMaster1.xml"],
    ...slides.map((_, i): [string, string, string] => [`rId${i + 2}`, `${R}/slide`, `slides/slide${i + 1}.xml`]),
    [`rId${slideCount + 2}`, `${R}/theme`, "theme/theme1.xml"],
  ]));

  add("ppt/slideMasters/slideMaster1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${PAPER}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
    `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>` +
    `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>` +
    `<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`);
  add("ppt/slideMasters/_rels/slideMaster1.xml.rels", rels([
    ["rId1", `${R}/slideLayout`, "../slideLayouts/slideLayout1.xml"],
    ["rId2", `${R}/theme`, "../theme/theme1.xml"],
  ]));

  add("ppt/slideLayouts/slideLayout1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">` +
    `<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>` +
    `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  add("ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels([
    ["rId1", `${R}/slideMaster`, "../slideMasters/slideMaster1.xml"],
  ]));

  add("ppt/theme/theme1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="IAN TECH AI"><a:themeElements>` +
    `<a:clrScheme name="IAN TECH"><a:dk1><a:srgbClr val="${INK}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>` +
    `<a:dk2><a:srgbClr val="25443D"/></a:dk2><a:lt2><a:srgbClr val="${PAPER}"/></a:lt2>` +
    `<a:accent1><a:srgbClr val="${TEAL}"/></a:accent1><a:accent2><a:srgbClr val="${MINT}"/></a:accent2>` +
    `<a:accent3><a:srgbClr val="62756E"/></a:accent3><a:accent4><a:srgbClr val="B84436"/></a:accent4>` +
    `<a:accent5><a:srgbClr val="805519"/></a:accent5><a:accent6><a:srgbClr val="31574E"/></a:accent6>` +
    `<a:hlink><a:srgbClr val="${TEAL}"/></a:hlink><a:folHlink><a:srgbClr val="${MUTED}"/></a:folHlink></a:clrScheme>` +
    `<a:fontScheme name="IAN TECH"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="IAN TECH"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>` +
    `<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>` +
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>` +
    `<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>` +
    `</a:themeElements></a:theme>`);

  slides.forEach((slide, i) => {
    add(`ppt/slides/slide${i + 1}.xml`, slide);
    add(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([
      ["rId1", `${R}/slideLayout`, "../slideLayouts/slideLayout1.xml"],
    ]));
  });

  const now = new Date().toISOString();
  add("docProps/core.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${esc(doc.title)}</dc:title><dc:creator>IAN TECH AI</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`);
  add("docProps/app.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
    `<Application>IAN TECH AI</Application><Slides>${slideCount}</Slides></Properties>`);

  return createZip(entries);
}
