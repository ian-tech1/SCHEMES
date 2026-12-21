import { inflateRawSync } from "node:zlib";

/**
 * Minimal read-only ZIP reader built on node:zlib only.
 *
 * PPTX (and DOCX/XLSX) files are ZIP containers. The project has no direct
 * zip dependency (`jszip`/`unzipper` exist only as transitive deps of
 * exceljs/docx, so importing them would be fragile), therefore slice D reads
 * the central directory itself. Only stored (0) and deflate (8) entries are
 * supported, which covers every Office Open XML producer.
 *
 * Safety limits guard against zip bombs: entry count, per-entry size and
 * total uncompressed size are all capped, encrypted entries are rejected,
 * and entry names are never used as filesystem paths.
 */
export type ZipEntry = { name: string; data: Buffer };

export type ZipReadOptions = {
  /** Only entries whose name passes this predicate are decompressed. */
  include?: (name: string) => boolean;
  maxEntries?: number;
  maxEntryBytes?: number;
  maxTotalBytes?: number;
};

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

export function readZipEntries(bytes: Buffer, options: ZipReadOptions = {}): ZipEntry[] {
  const maxEntries = options.maxEntries ?? 512;
  const maxEntryBytes = options.maxEntryBytes ?? 8 * 1024 * 1024;
  const maxTotalBytes = options.maxTotalBytes ?? 32 * 1024 * 1024;
  if (bytes.length < 22) throw new Error("File is not a valid ZIP-based Office document.");

  // Locate the End Of Central Directory record (scan the trailing comment window).
  let eocd = -1;
  const scanStart = Math.max(0, bytes.length - 22 - 65_536);
  for (let offset = bytes.length - 22; offset >= scanStart; offset--) {
    if (bytes.readUInt32LE(offset) === EOCD_SIGNATURE) { eocd = offset; break; }
  }
  if (eocd < 0) throw new Error("File is not a valid ZIP-based Office document.");
  const entryCount = bytes.readUInt16LE(eocd + 10);
  const centralOffset = bytes.readUInt32LE(eocd + 16);
  if (entryCount > maxEntries) throw new Error("Office document contains too many parts to index safely.");

  const entries: ZipEntry[] = [];
  let total = 0;
  let cursor = centralOffset;
  for (let index = 0; index < entryCount; index++) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new Error("Office document ZIP directory is corrupt.");
    }
    const flags = bytes.readUInt16LE(cursor + 8);
    const method = bytes.readUInt16LE(cursor + 10);
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const uncompressedSize = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    cursor += 46 + nameLength + extraLength + commentLength;

    if (!name || name.endsWith("/")) continue;
    if (options.include && !options.include(name)) continue;
    if (flags & 0x1) throw new Error("Password-protected Office documents cannot be indexed.");
    if (uncompressedSize > maxEntryBytes) throw new Error(`Office document part ${name} is too large to index.`);
    total += uncompressedSize;
    if (total > maxTotalBytes) throw new Error("Office document expands beyond the safe indexing limit.");

    if (localOffset + 30 > bytes.length || bytes.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
      throw new Error("Office document ZIP directory is corrupt.");
    }
    const localNameLength = bytes.readUInt16LE(localOffset + 26);
    const localExtraLength = bytes.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) throw new Error("Office document ZIP directory is corrupt.");
    const compressed = bytes.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = inflateRawSync(compressed, { maxOutputLength: maxEntryBytes });
    else throw new Error(`Unsupported ZIP compression method ${method} in Office document.`);
    if (data.length !== uncompressedSize && uncompressedSize !== 0xffffffff) {
      // Some producers write data descriptors; trust the decompressed bytes
      // but keep the size caps enforced above via maxOutputLength.
      if (data.length > maxEntryBytes) throw new Error(`Office document part ${name} is too large to index.`);
    }
    entries.push({ name, data });
  }
  return entries;
}
