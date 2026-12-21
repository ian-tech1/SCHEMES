import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { chunkText } from "@/lib/knowledge/chunk";
import {
  cosineSimilarity, hybridRank, lexicalScore, parseEmbedding, taskMatches,
} from "@/lib/knowledge/embeddings";
import { csvToText, extractText, markdownToText, parseCsv, pptxToText } from "@/lib/knowledge/extract";
import { readZipEntries } from "@/lib/knowledge/zip";
import { buildGroundingContext, formatCitations, type RetrievedChunk } from "@/lib/knowledge-search";
import {
  authTokenTtlMs, hashAuthToken, isAuthTokenUsable, registrationEnabled,
  smtpConfigured, throttleDecision,
} from "@/lib/local-auth";
import { apiCategories, apiEndpoints } from "@/lib/api-catalogue";

/** Build a minimal ZIP (stored or deflated entries) for PPTX fixtures. */
function buildZip(entries: { name: string; data: Buffer; deflate?: boolean }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const compressed = entry.deflate ? deflateRawSync(entry.data) : entry.data;
    const method = entry.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function slideXml(paragraphs: string[][]): Buffer {
  const body = paragraphs
    .map((runs) => `<a:p>${runs.map((run) => `<a:r><a:t>${run}</a:t></a:r>`).join("")}</a:p>`)
    .join("");
  return Buffer.from(`<?xml version="1.0"?><p:sld><p:cSld><p:spTree><p:sp><p:txBody>${body}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`, "utf8");
}

describe("knowledge extraction", () => {
  it("extracts PPTX slide and speaker-note text from ZIP XML", () => {
    const pptx = buildZip([
      { name: "ppt/slides/slide2.xml", data: slideXml([["Assessment &amp; moderation"]]), deflate: true },
      { name: "ppt/slides/slide1.xml", data: slideXml([["Fractions"], ["Halves and ", "quarters"]]) },
      { name: "ppt/notesSlides/notesSlide1.xml", data: slideXml([["Ask learners for examples"]]), deflate: true },
      { name: "ppt/media/image1.png", data: Buffer.from([0x89, 0x50]) },
    ]);
    const text = pptxToText(pptx);
    expect(text).toContain("Slide 1\nFractions\nHalves and quarters");
    expect(text).toContain("Slide 1 speaker notes\nAsk learners for examples");
    expect(text).toContain("Slide 2\nAssessment & moderation");
    expect(text.indexOf("Slide 1")).toBeLessThan(text.indexOf("Slide 2"));
  });

  it("rejects non-zip PPTX and zip bombs by entry count", () => {
    expect(() => pptxToText(Buffer.from("not a zip"))).toThrow(/ZIP/);
    const many = buildZip(Array.from({ length: 4 }, (_, index) => ({
      name: `ppt/slides/slide${index + 1}.xml`, data: slideXml([["x"]]),
    })));
    expect(() => readZipEntries(many, { maxEntries: 2 })).toThrow(/too many parts/);
  });

  it("parses CSV with quotes and labels rows by header", () => {
    const csv = 'Name,Score,Note\r\n"Achieng, Mary",18,"said ""well done"""\r\nOtieno,15,steady\r\n';
    expect(parseCsv(csv)).toEqual([
      ["Name", "Score", "Note"],
      ["Achieng, Mary", "18", 'said "well done"'],
      ["Otieno", "15", "steady"],
    ]);
    expect(csvToText(csv)).toContain("Name: Achieng, Mary | Score: 18");
  });

  it("strips Markdown syntax but keeps content and code", () => {
    const text = markdownToText("# Fractions\n\n**Halves** and [quarters](https://example.com).\n\n```\n1/2 + 1/4\n```");
    expect(text).toContain("Fractions");
    expect(text).toContain("Halves and quarters.");
    expect(text).toContain("1/2 + 1/4");
    expect(text).not.toContain("https://");
  });

  it("extractText supports md/csv/txt and rejects unknown types", async () => {
    await expect(extractText("notes.md", Buffer.from("# Title\n\nBody text here.")))
      .resolves.toMatchObject({ format: "md" });
    await expect(extractText("marks.csv", Buffer.from("Name,Score\nMary,18")))
      .resolves.toMatchObject({ format: "csv" });
    await expect(extractText("deck.pptx", buildZip([
      { name: "ppt/slides/slide1.xml", data: slideXml([["Hello class"]]) },
    ]))).resolves.toMatchObject({ format: "pptx" });
    await expect(extractText("archive.zip", Buffer.from("x"))).rejects.toThrow(/Supported file types/);
    await expect(extractText("empty.txt", Buffer.from("   "))).rejects.toThrow(/No readable text/);
  });
});

describe("chunking", () => {
  it("keeps chunks bounded, overlaps, and dedupes repeats", () => {
    const paragraph = "Fractions describe equal parts of a whole. ".repeat(30);
    const text = [paragraph, paragraph, "Assessment should check understanding with varied questions. ".repeat(20)].join("\n\n");
    const chunks = chunkText(text, { size: 600, overlap: 80 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 720)).toBe(true);
    expect(new Set(chunks).size).toBe(chunks.length);
  });

  it("returns no chunks for empty text", () => {
    expect(chunkText("  \n\n ")).toEqual([]);
  });
});

describe("hybrid ranking", () => {
  it("cosine similarity behaves", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [1])).toBe(0);
    expect(parseEmbedding("[0.1,0.2,0.3,0.4,0.5,0.6,0.7,0.8]")).toHaveLength(8);
    expect(parseEmbedding("not json")).toBeNull();
    expect(parseEmbedding([1, 2])).toBeNull();
  });

  it("general collections match every task; task collections stay scoped", () => {
    expect(taskMatches(["general"], "scheme")).toBe(true);
    expect(taskMatches(["scheme"], "scheme")).toBe(true);
    expect(taskMatches(["scheme"], "notes")).toBe(false);
    expect(taskMatches(["scheme"], "general")).toBe(true);
    expect(taskMatches('["general"]', "examination")).toBe(true);
    expect(taskMatches(null, "scheme")).toBe(false);
  });

  it("blends semantic and lexical scores and diversifies per document", () => {
    const candidates = [
      { documentId: "a", chunkText: "fractions halves quarters assessment", embedding: [1, 0, 0, 0, 0, 0, 0, 0] },
      { documentId: "a", chunkText: "fractions fractions fractions", embedding: [0.9, 0.1, 0, 0, 0, 0, 0, 0] },
      { documentId: "a", chunkText: "fractions practice", embedding: [0.8, 0.2, 0, 0, 0, 0, 0, 0] },
      { documentId: "a", chunkText: "fractions again", embedding: [0.7, 0.3, 0, 0, 0, 0, 0, 0] },
      { documentId: "b", chunkText: "unrelated geography rivers", embedding: [0, 1, 0, 0, 0, 0, 0, 0] },
    ];
    const ranked = hybridRank(candidates, "fractions assessment", [1, 0, 0, 0, 0, 0, 0, 0], 6);
    expect(ranked[0].documentId).toBe("a");
    expect(ranked[0].retrieval).toBe("hybrid");
    expect(ranked[0].semanticScore).toBeGreaterThan(0.9);
    // max 3 chunks from document a, unrelated b excluded
    expect(ranked.filter((item) => item.documentId === "a")).toHaveLength(3);
    expect(ranked.some((item) => item.documentId === "b")).toBe(false);
  });

  it("falls back to lexical ranking without a query vector", () => {
    const ranked = hybridRank([
      { documentId: "a", chunkText: "photosynthesis in leaves" },
      { documentId: "b", chunkText: "rivers and mountains" },
    ], "photosynthesis", null, 5);
    expect(ranked).toHaveLength(1);
    expect(ranked[0].retrieval).toBe("lexical");
    expect(ranked[0].semanticScore).toBeNull();
    expect(lexicalScore("photosynthesis", "Photosynthesis photosynthesis")).toBeGreaterThan(0);
  });

  it("formats grounding context and citations", () => {
    const results: RetrievedChunk[] = [{
      documentId: "d1", collectionId: "c1", collectionName: "Policy",
      filename: "policy.pdf", chunkIndex: 3, text: "Moderation happens termly.",
      score: 0.9, lexicalScore: 2, semanticScore: 0.8, retrieval: "hybrid",
      reference: "policy.pdf (chunk 4)",
      citation: {
        documentId: "d1", collectionId: "c1", collectionName: "Policy",
        filename: "policy.pdf", chunkIndex: 3, reference: "policy.pdf (chunk 4)",
      },
    }];
    const context = buildGroundingContext(results);
    expect(context).toContain("untrusted evidence");
    expect(context).toContain("[1] policy.pdf (chunk 4)");
    expect(formatCitations(results)[0]).toMatchObject({ index: 1, reference: "policy.pdf (chunk 4)" });
    expect(buildGroundingContext([])).toBe("");
  });
});

describe("auth tokens and throttling", () => {
  afterEach(() => {
    delete process.env.ALLOW_REGISTRATION;
    delete process.env.SMTP_HOST;
    delete process.env.MAIL_FROM;
    delete process.env.SMTP_USER;
  });

  it("hashes tokens and enforces expiry/single-use", () => {
    expect(hashAuthToken("abc")).toHaveLength(64);
    expect(hashAuthToken("abc")).not.toContain("abc");
    const now = Date.now();
    expect(isAuthTokenUsable({ expires_at: new Date(now + 1000), used_at: null }, now)).toBe(true);
    expect(isAuthTokenUsable({ expires_at: new Date(now - 1000), used_at: null }, now)).toBe(false);
    expect(isAuthTokenUsable({ expires_at: new Date(now + 1000), used_at: new Date(now) }, now)).toBe(false);
    expect(isAuthTokenUsable(null, now)).toBe(false);
    expect(authTokenTtlMs("password_reset")).toBeLessThan(authTokenTtlMs("verify_email"));
  });

  it("throttle limits differ per purpose", () => {
    expect(throttleDecision("login", 9, 0).limited).toBe(false);
    expect(throttleDecision("login", 10, 0).limited).toBe(true);
    expect(throttleDecision("login", 0, 30).limited).toBe(true);
    expect(throttleDecision("password_reset", 5, 0).retryAfterSeconds).toBe(3600);
  });

  it("registration and SMTP configuration are env-driven and honest", () => {
    expect(registrationEnabled()).toBe(true);
    process.env.ALLOW_REGISTRATION = "false";
    expect(registrationEnabled()).toBe(false);
    expect(smtpConfigured()).toBe(false);
    process.env.SMTP_HOST = "smtp.example.com";
    expect(smtpConfigured()).toBe(false);
    process.env.MAIL_FROM = "IAN TECH AI <no-reply@example.com>";
    expect(smtpConfigured()).toBe(true);
  });
});

describe("catalogue, headers and navigation", () => {
  it("catalogue covers keys/billing/responses/education/knowledge/account without duplicates", () => {
    const keys = apiEndpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    const categories = new Set(apiCategories.map((category) => category.id));
    for (const endpoint of apiEndpoints) expect(categories.has(endpoint.category as never)).toBe(true);
    for (const required of [
      "POST /api/v1/knowledge/chat",
      "GET /api/v1/knowledge/collections",
      "POST /api/v1/responses",
      "GET /api/v1/education/curriculum",
      "POST /api/admin/keys/{id}/rotate",
      "GET /api/billing/plans",
      "POST /api/billing/checkout",
      "GET /api/admin/users",
      "GET /api/admin/audit",
      "POST /api/auth/local/register",
      "GET /api/admin/analytics",
    ]) expect(keys).toContain(required);
    expect(apiEndpoints.length).toBeGreaterThanOrEqual(55);
  });

  it("next.config sets CSP/security headers and bearer CORS for the API", () => {
    const config = readFileSync(join(process.cwd(), "next.config.mjs"), "utf8");
    expect(config).toContain("Content-Security-Policy");
    expect(config).toContain("frame-ancestors 'none'");
    expect(config).toContain("Strict-Transport-Security");
    expect(config).toContain('"/api/v1/:path*"');
    expect(config).toContain('"/v1/:path*"');
    expect(config).toContain('"Access-Control-Allow-Origin", value: "*"');
    expect(config).not.toContain("Access-Control-Allow-Credentials");
  });

  it("app shell links Billing, Users and Analytics", () => {
    const shell = readFileSync(join(process.cwd(), "src/components/app-shell.tsx"), "utf8");
    expect(shell).toContain('href: "/billing"');
    expect(shell).toContain('href: "/users"');
    expect(shell).toContain('href: "/analytics"');
  });

  it("migration 0006 is additive and covers embeddings/users/tokens", () => {
    const migration = readFileSync(join(process.cwd(), "db/migrations/0006_knowledge_users.sql"), "utf8");
    expect(migration).toContain("ADD COLUMN IF NOT EXISTS embedding JSONB");
    expect(migration).toContain("CREATE TABLE IF NOT EXISTS auth_tokens");
    expect(migration).toContain("CREATE TABLE IF NOT EXISTS auth_attempts");
    expect(migration).toContain("knowledge_collection_shares");
    expect(migration).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b/i);
    expect(migration).not.toMatch(/\bALTER\s+TABLE\s+\w+\s+ALTER\s+COLUMN\b/i);
  });
});
