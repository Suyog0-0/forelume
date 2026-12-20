import pg from "pg";
import { sanitizeLogMessage } from "./diagnostics.ts";

export type PoolKind = "writer" | "reader" | "admin";
const pools: Partial<Record<PoolKind, pg.Pool>> = {};

const cleanEnv = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

export function strictConnectionString(value: string, kind: PoolKind = "writer"): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`Invalid database connection URI for '${kind}'. Check the environment variable format.`);
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") {
    throw new Error(`Unsupported database protocol for '${kind}'. Expected postgresql:// or postgres://.`);
  }
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1" || url.hostname === "[::1]";
  // Off this machine the certificate is always verified, whatever the URL asks for (disable and no-verify included).
  if (!isLocal) {
    url.searchParams.delete("ssl");
    url.searchParams.delete("uselibpqcompat");
    url.searchParams.set("sslmode", "verify-full");
  }
  return url.toString();
}

export function expectedEnvDescription(kind: PoolKind): string {
  if (kind === "admin") return "DATABASE_URL_DIRECT or DATABASE_URL";
  if (kind === "reader") return "DATABASE_URL_READONLY or DATABASE_URL";
  return "DATABASE_URL";
}

export function urlFor(kind: PoolKind): string | undefined {
  if (kind === "admin") return cleanEnv(process.env.DATABASE_URL_DIRECT) || cleanEnv(process.env.DATABASE_URL);
  if (kind === "reader") return cleanEnv(process.env.DATABASE_URL_READONLY) || cleanEnv(process.env.DATABASE_URL);
  return cleanEnv(process.env.DATABASE_URL);
}

/** Return one process-reused pool per database privilege boundary. */
export function getPool(kind: PoolKind = "writer"): pg.Pool {
  const existing = pools[kind];
  if (existing) return existing;
  const connectionString = urlFor(kind);
  if (!connectionString) {
    throw new Error(`No database URL set for '${kind}' (expected ${expectedEnvDescription(kind)}). Check server or workflow environment configuration.`);
  }
  if (kind === "reader" && !cleanEnv(process.env.DATABASE_URL_READONLY)) {
    console.warn(JSON.stringify({ operation: "reader-pool", phase: "configuration", message: "DATABASE_URL_READONLY is not set; read-only queries are using the writer credential" }));
  }
  const pool = new pg.Pool({
    connectionString: strictConnectionString(connectionString, kind),
    max: kind === "reader" ? 6 : 1,
    connectionTimeoutMillis: 8_000,
    idleTimeoutMillis: 30_000,
    maxLifetimeSeconds: 300,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    statement_timeout: 12_000,
    query_timeout: 15_000,
  });
  pool.on("error", (error: Error & { code?: string }) => {
    console.error(JSON.stringify({ operation: "idle-pool-client", phase: "connection", code: error.code ?? null, message: sanitizeLogMessage(error.message) }));
  });
  pools[kind] = pool;
  return pool;
}

/** Close an initialized pool without throwing if it was never created. */
export async function closePool(kind: PoolKind = "writer"): Promise<void> {
  const existing = pools[kind];
  if (!existing) return;
  delete pools[kind];
  await existing.end();
}
