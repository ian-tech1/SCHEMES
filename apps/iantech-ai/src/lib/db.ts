import mysql, { type Pool, type PoolConnection, type ResultSetHeader } from "mysql2/promise";

let pool: Pool | undefined;

export function getDb(): Pool {
  if (pool) return pool;
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) throw new Error("DATABASE_URL is not configured.");
  const url = new URL(raw);
  if (!/^mysql:|^mariadb:/i.test(url.protocol)) throw new Error("DATABASE_URL must be a MySQL-compatible URL.");
  const sslDisabled = process.env.DATABASE_SSL === "false";
  pool = mysql.createPool({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
    charset: "utf8mb4",
    timezone: "Z",
    waitForConnections: true,
    connectionLimit: 10,
    maxIdle: 5,
    idleTimeout: 240_000,
    queueLimit: 100,
    connectTimeout: 12_000,
    enableKeepAlive: true,
    multipleStatements: false,
    ...(sslDisabled ? {} : { ssl: { rejectUnauthorized: true } }),
  });
  return pool;
}

export async function rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [result] = await getDb().execute(sql, params as never[]);
  return result as unknown as T[];
}

export async function execute(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [result] = await getDb().execute(sql, params as never[]);
  return result as ResultSetHeader;
}

export async function withTransaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await getDb().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try { await connection.rollback(); } catch { /* Preserve the original error. */ }
    throw error;
  } finally {
    connection.release();
  }
}
