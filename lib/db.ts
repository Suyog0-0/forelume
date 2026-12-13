import pg from "pg";

type PoolKind = "writer" | "reader" | "admin";
const pools: Partial<Record<PoolKind, pg.Pool>> = {};

function strictConnectionString(value: string): string {
  const url = new URL(value);
  const mode = url.searchParams.get("sslmode");
  if (["prefer", "require", "verify-ca"].includes(mode ?? "")) url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}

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
  const pool = new pg.Pool({ connectionString: strictConnectionString(connectionString), max: kind === "reader" ? 6 : 1, connectionTimeoutMillis: 8_000, idleTimeoutMillis: 30_000, maxLifetimeSeconds: 300, keepAlive: true, keepAliveInitialDelayMillis: 10_000, statement_timeout: 12_000, query_timeout: 15_000 });
  pool.on("error", (error: Error & { code?: string }) => {
    console.error(JSON.stringify({ operation: "idle-pool-client", phase: "connection", code: error.code ?? null, message: error.message }));
  });
  pools[kind] = pool;
  return pool;
}
