/**
 * Paragraph-aware chunking for knowledge indexing.
 *
 * Splits on paragraph boundaries first, then sentences, then hard character
 * windows, targeting ~1200 characters per chunk with ~120 characters of
 * overlap so a fact straddling a boundary is still retrievable whole.
 */
export type ChunkOptions = { size?: number; overlap?: number; maxChunks?: number };

export function normalizeExtractedText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitLongBlock(block: string, size: number): string[] {
  if (block.length <= size) return [block];
  const sentences = block.match(/[^.!?\n]+[.!?]+["')\]]*\s*|[^.!?\n]+$/g) || [block];
  const pieces: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (sentence.length > size) {
      if (current.trim()) pieces.push(current.trim());
      current = "";
      for (let start = 0; start < sentence.length; start += size) {
        pieces.push(sentence.slice(start, start + size).trim());
      }
      continue;
    }
    if (current.length + sentence.length > size && current.trim()) {
      pieces.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) pieces.push(current.trim());
  return pieces.filter(Boolean);
}

export function chunkText(rawText: string, options: ChunkOptions = {}): string[] {
  const size = Math.max(200, options.size ?? 1200);
  const overlap = Math.min(Math.max(0, options.overlap ?? 120), Math.floor(size / 3));
  const maxChunks = options.maxChunks ?? 2000;
  const text = normalizeExtractedText(rawText);
  if (!text) return [];

  const blocks = text.split(/\n{2,}/).flatMap((block) => splitLongBlock(block.trim(), size)).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  const flush = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = "";
  };
  for (const block of blocks) {
    if (current && current.length + block.length + 2 > size) {
      const previous = current;
      flush();
      // Carry a short tail of the previous chunk for boundary context,
      // starting at a word boundary where possible.
      if (overlap > 0 && previous.length > overlap) {
        let tail = previous.slice(-overlap);
        const space = tail.indexOf(" ");
        if (space > 0 && space < overlap / 2) tail = tail.slice(space + 1);
        current = `${tail.trim()}\n\n`;
      }
    }
    current += (current && !current.endsWith("\n\n") ? "\n\n" : "") + block;
    if (chunks.length >= maxChunks) break;
  }
  flush();
  // Drop exact-duplicate chunks (repeated headers/footers in exports).
  const seen = new Set<string>();
  return chunks.filter((chunk) => {
    const key = chunk.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, maxChunks);
}
