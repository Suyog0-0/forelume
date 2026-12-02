import fs from "node:fs";
import path from "node:path";
import { getPool } from "../lib/db.js";

const dir = "db/migrations";
const pool = getPool("admin");

await pool.query(
  "CREATE TABLE IF NOT EXISTS schema_migration (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
);
const done = new Set((await pool.query("SELECT version FROM schema_migration")).rows.map((row) => row.version));
const files = fs.readdirSync(dir).filter((file) => file.endsWith(".sql")).sort();

for (const file of files) {
  if (done.has(file)) {
    console.log("skip   ", file);
    continue;
  }
  const sql = fs.readFileSync(path.join(dir, file), "utf8");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("INSERT INTO schema_migration (version) VALUES ($1)", [file]);
    await client.query("COMMIT");
    console.log("applied", file);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("FAILED ", file, error.message);
    process.exitCode = 1;
    break;
  } finally {
    client.release();
  }
}

await pool.end();
