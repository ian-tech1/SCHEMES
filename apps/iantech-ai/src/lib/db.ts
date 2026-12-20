import pg, { type Pool, type PoolClient, type QueryResult } from "pg";

const { Pool: PgPool } = pg;
// node-pg returns BIGINT (int8, OID 20) as a string by default, which broke
// provider_id comparisons (number from JSON vs string from DB) and profile
// parsing. IDs/counts in this app are far below Number.MAX_SAFE_INTEGER.
pg.types.setTypeParser(20, (value: string) => Number(value));
let pool: (Pool & { getConnection: () => Promise<DbConnection> }) | undefined;

type ExecuteResult = { affectedRows: number; insertId?: number; rowCount?: number };
export type DbConnection = {
  execute(sql: string, params?: unknown[]): Promise<[unknown, ExecuteResult]>;
  beginTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(): void;
};

function normalizeSql(sql: string, params: unknown[]) {
  let index = 0;
  const rewritten = sql
    .replace(/\?/g, () => `$${++index}`)
    .replace(/UTC_TIMESTAMP\(\)/gi, "CURRENT_TIMESTAMP")
    .replace(/UTC_DATE\(\)/gi, "CURRENT_DATE")
    .replace(/DATE_FORMAT\(CURRENT_TIMESTAMP,'%Y-%m-01'\)/gi, "DATE_TRUNC('month', CURRENT_TIMESTAMP)::date")
    .replace(/DATE_FORMAT\(CURRENT_TIMESTAMP,'%Y-%m'\)/gi, "TO_CHAR(CURRENT_TIMESTAMP,'YYYY-MM')")
    .replace(/INTERVAL\s+(\d+)\s+(MINUTE|DAY|SECOND)/gi, "INTERVAL '$1 $2'");
  return { sql: rewritten, params };
}

function normalizeConnectionString(raw: string) {
  // pg-connection-string warns that these legacy modes will change semantics in v3.
  // The pool below already requires certificate verification, so make that intent
  // explicit while preserving all other Neon connection parameters.
  return raw.replace(/([?&]sslmode=)(prefer|require|verify-ca)(?=(&|$))/i, "$1verify-full");
}

async function executeOn(client: { query: (sql: string, params?: unknown[]) => Promise<QueryResult> }, sql: string, params: unknown[] = []): Promise<[unknown, ExecuteResult]> {
  const query = normalizeSql(sql, params);
  const result = await client.query(query.sql, query.params);
  const rows = result.rows as unknown[];
  const meta: ExecuteResult = { affectedRows: result.rowCount || 0, rowCount: result.rowCount || 0, insertId: Number((rows[0] as { id?: unknown } | undefined)?.id || 0) || undefined };
  return (/^\s*(SELECT|WITH|SHOW|EXPLAIN)\b/i.test(query.sql) ? [rows, meta] : [meta, meta]);
}

export function getDb(): Pool & { getConnection: () => Promise<DbConnection> } {
  if (pool) return pool;
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) throw new Error("DATABASE_URL is not configured.");
  if (!/^postgres(?:ql)?:/i.test(raw)) throw new Error("DATABASE_URL must be a PostgreSQL URL.");
  const pgPool = new PgPool({ connectionString: normalizeConnectionString(raw), max: 10, idleTimeoutMillis: 240_000, connectionTimeoutMillis: 12_000, ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: true } });
  pool = Object.assign(pgPool, { getConnection: async () => makeConnection(await pgPool.connect()) });
  return pool;
}

function makeConnection(client: PoolClient): DbConnection {
  return {
    execute: (sql, params = []) => executeOn(client, sql, params),
    beginTransaction: async () => { await client.query("BEGIN"); },
    commit: async () => { await client.query("COMMIT"); },
    rollback: async () => { await client.query("ROLLBACK"); },
    release: () => client.release(),
  };
}

export async function rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const query = normalizeSql(sql, params);
  const result = await getDb().query(query.sql, query.params);
  return result.rows as T[];
}

export async function execute(sql: string, params: unknown[] = []): Promise<ExecuteResult> {
  const [, result] = await executeOn(getDb(), sql, params);
  return result;
}

export async function withTransaction<T>(work: (connection: DbConnection) => Promise<T>): Promise<T> {
  const connection = await getDb().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try { await connection.rollback(); } catch { /* Preserve original error. */ }
    throw error;
  } finally {
    connection.release();
  }
}
