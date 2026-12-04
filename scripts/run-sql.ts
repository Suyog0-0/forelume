import fs from "node:fs";
import { getPool } from "../lib/db.ts";
const file = process.argv[2];
if (!file) throw new Error("Usage: npm run sql -- <file.sql>");
const pool = getPool("admin");
try { await pool.query(fs.readFileSync(file, "utf8")); console.log("Done:", file); }
finally { await pool.end(); }
