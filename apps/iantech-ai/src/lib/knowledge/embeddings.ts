import { callProviderJson, listConfiguredModels } from "@/lib/provider";

/**
 * Embeddings + hybrid ranking for knowledge retrieval.
 *
 * Vectors come from the already-configured OpenAI-compatible provider
 * (POST /embeddings via provider.ts) when an embedding model is available:
 * `EMBEDDING_MODEL` env wins, otherwise the first configured model whose ID
 * contains "embed". When no embedding model is configured — or the provider
 * call fails — everything degrades to lexical ranking; uploads and search
 * never fail just because embeddings are unavailable. Vectors are stored as
 * JSONB arrays (migration 0006) and compared with cosine similarity here,
 * so no pgvector extension is required.
 */

export function queryTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])].slice(0, 24);
}

/** Term-frequency lexical score (same weighting the original search used). */
export function lexicalScore(query: string, text: string): number {
  const haystack = text.toLowerCase();
  let score = 0;
  for (const term of queryTerms(query)) {
    const matches = haystack.split(term).length - 1;
    if (matches) score += Math.min(matches, 4) * (term.length > 5 ? 1.5 : 1);
  }
  return score;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0; let normA = 0; let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Accept a JSONB value (array or JSON string) and return a clean vector. */
export function parseEmbedding(value: unknown): number[] | null {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try { parsed = JSON.parse(value); } catch { return null; }
  }
  if (!Array.isArray(parsed) || parsed.length < 8 || parsed.length > 8192) return null;
  const vector = parsed.map((item) => Number(item));
  return vector.every((item) => Number.isFinite(item)) ? vector : null;
}

/**
 * Collection task matching. `general` collections match EVERY task (the
 * documented behaviour the old exact-match query violated), a task-specific
 * collection matches its own task, and a `general` search may use any
 * collection the caller can access.
 */
export function taskMatches(allowedTasks: unknown, taskType: string): boolean {
  let tasks: string[] = [];
  if (Array.isArray(allowedTasks)) tasks = allowedTasks.filter((item): item is string => typeof item === "string");
  else if (typeof allowedTasks === "string") {
    try { const parsed = JSON.parse(allowedTasks); if (Array.isArray(parsed)) tasks = parsed; } catch { tasks = []; }
  }
  if (taskType === "general") return true;
  return tasks.includes("general") || tasks.includes(taskType);
}

export type RankCandidate = {
  documentId: string;
  chunkText: string;
  embedding?: unknown;
};

export type RankedCandidate<T extends RankCandidate> = T & {
  score: number;
  lexicalScore: number;
  semanticScore: number | null;
  retrieval: "hybrid" | "lexical";
};

/**
 * Hybrid rank: 0.55 * cosine (clamped to 0..1) + 0.45 * normalized lexical
 * when a query vector and chunk vector both exist, otherwise lexical only.
 * Results are diversified to at most `maxPerDocument` chunks per document so
 * one long file cannot crowd out every other source in grounded answers.
 */
export function hybridRank<T extends RankCandidate>(
  candidates: T[],
  query: string,
  queryVector: number[] | null,
  limit = 6,
  maxPerDocument = 3,
): RankedCandidate<T>[] {
  const scored = candidates.map((candidate) => {
    const lexical = lexicalScore(query, candidate.chunkText);
    const vector = queryVector ? parseEmbedding(candidate.embedding) : null;
    const semantic = vector && queryVector ? cosineSimilarity(queryVector, vector) : null;
    return { candidate, lexical, semantic };
  });
  const maxLexical = Math.max(0, ...scored.map((item) => item.lexical));
  const ranked = scored
    .map(({ candidate, lexical, semantic }) => {
      const normalizedLexical = maxLexical > 0 ? lexical / maxLexical : 0;
      const hybrid = semantic !== null;
      const score = hybrid
        ? 0.55 * Math.max(0, Math.min(1, semantic)) + 0.45 * normalizedLexical
        : normalizedLexical;
      return {
        ...candidate,
        score: Number(score.toFixed(6)),
        lexicalScore: lexical,
        semanticScore: semantic === null ? null : Number(semantic.toFixed(6)),
        retrieval: (hybrid ? "hybrid" : "lexical") as "hybrid" | "lexical",
      };
    })
    // A chunk needs lexical evidence or a clearly-related vector; this keeps
    // unrelated embedded chunks out of grounded prompts.
    .filter((item) => item.lexicalScore > 0 || (item.semanticScore !== null && item.semanticScore >= 0.35))
    .sort((a, b) => b.score - a.score || b.lexicalScore - a.lexicalScore);

  const perDocument = new Map<string, number>();
  const selected: RankedCandidate<T>[] = [];
  for (const item of ranked) {
    const count = perDocument.get(item.documentId) || 0;
    if (count >= maxPerDocument) continue;
    perDocument.set(item.documentId, count + 1);
    selected.push(item);
    if (selected.length >= limit) break;
  }
  return selected;
}

export async function embeddingModel(): Promise<string | null> {
  const configured = process.env.EMBEDDING_MODEL?.trim();
  if (configured) return configured;
  try {
    const models = await listConfiguredModels();
    return models.find((model) => /embed/i.test(model.id))?.id || null;
  } catch {
    return null;
  }
}

type EmbeddingResponse = { data?: { index?: number; embedding?: number[] }[] };

/**
 * Embed texts through the configured provider. Returns null (never throws)
 * when no embedding model is configured or the provider rejects the call,
 * so ingestion/search can fall back to lexical ranking.
 */
export async function embedTexts(texts: string[]): Promise<{ vectors: number[][]; model: string } | null> {
  const inputs = texts.map((text) => text.slice(0, 8000)).filter(Boolean);
  if (!inputs.length) return null;
  const model = await embeddingModel();
  if (!model) return null;
  try {
    const vectors: number[][] = [];
    for (let start = 0; start < inputs.length; start += 32) {
      const batch = inputs.slice(start, start + 32);
      const { body } = await callProviderJson({ endpoint: "embeddings", model, body: { input: batch } });
      const data = (body as EmbeddingResponse).data;
      if (!Array.isArray(data) || data.length !== batch.length) return null;
      const ordered = [...data].sort((a, b) => Number(a.index || 0) - Number(b.index || 0));
      for (const item of ordered) {
        const vector = parseEmbedding(item.embedding);
        if (!vector) return null;
        vectors.push(vector);
      }
    }
    const dimensions = vectors[0]?.length || 0;
    if (!dimensions || vectors.some((vector) => vector.length !== dimensions)) return null;
    return { vectors, model };
  } catch {
    return null;
  }
}

export async function embedQuery(query: string): Promise<{ vector: number[]; model: string } | null> {
  const result = await embedTexts([query.slice(0, 4000)]);
  return result ? { vector: result.vectors[0], model: result.model } : null;
}
