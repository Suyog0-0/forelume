import fs from "node:fs";
import path from "node:path";
import { getPool } from "../lib/db.ts";

const directory = "db/migrations";
const pool = getPool("admin");
try {
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migration (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const done = new Set((await pool.query<{ version: string }>("SELECT version FROM schema_migration")).rows.map(({ version }) => version));
  for (const file of fs.readdirSync(directory).filter((entry) => entry.endsWith(".sql")).sort()) {
    if (done.has(file)) { console.log("skip   ", file); continue; }
    const sql = fs.readFileSync(path.join(directory, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN"); await client.query(sql); await client.query("INSERT INTO schema_migration (version) VALUES ($1)", [file]); await client.query("COMMIT");
      console.log("applied", file);
    } catch (error: unknown) {
      await client.query("ROLLBACK");
      console.error("Migration failed", file, error instanceof Error ? error.message : "unknown error");
      process.exitCode = 1; break;
    } finally { client.release(); }
  }
} finally { await pool.end(); }
