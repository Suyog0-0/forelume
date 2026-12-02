// Usage: node --env-file=.env scripts/run-sql.js db/demo/file.sql
import fs from "node:fs";
import { getPool } from "../lib/db.js";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node --env-file=.env scripts/run-sql.js <file.sql>");
  process.exit(1);
}

const pool = getPool("admin");
await pool.query(fs.readFileSync(file, "utf8"));
console.log("Done:", file);
await pool.end();
