import pg from "pg";

type PoolKind = "writer" | "reader" | "admin";
const pools: Partial<Record<PoolKind, pg.Pool>> = {};

function urlFor(kind: PoolKind): string | undefined {
  if (kind === "admin") return process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
  if (kind === "reader") return process.env.DATABASE_URL_READONLY || process.env.DATABASE_URL;
  return process.env.DATABASE_URL;
}

/** Return one process-reused pool per database privilege boundary. */
export function getPool(kind: PoolKind = "writer"): pg.Pool {
  const existing = pools[kind];
  if (existing) return existing;
  const connectionString = urlFor(kind);
  if (!connectionString) throw new Error(`No database URL set for '${kind}'. Check server environment configuration.`);
  const pool = new pg.Pool({ connectionString, max: kind === "reader" ? 2 : 1, connectionTimeoutMillis: 20_000, idleTimeoutMillis: 10_000 });
  pools[kind] = pool;
  return pool;
}
