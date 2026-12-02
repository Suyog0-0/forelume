import pg from "pg";

const pools = {};

function urlFor(kind) {
  if (kind === "admin") return process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
  if (kind === "reader") return process.env.DATABASE_URL_READONLY || process.env.DATABASE_URL;
  return process.env.DATABASE_URL;
}

// kind: writer (pipeline), reader (API), or admin (migrations and recovery tools).
export function getPool(kind = "writer") {
  if (!pools[kind]) {
    const connectionString = urlFor(kind);
    if (!connectionString) {
      throw new Error(`No database URL set for '${kind}'. Check your environment file.`);
    }
    pools[kind] = new pg.Pool({
      connectionString,
      max: kind === "reader" ? 2 : 1,
      connectionTimeoutMillis: 20_000,
      idleTimeoutMillis: 10_000,
    });
  }
  return pools[kind];
}
