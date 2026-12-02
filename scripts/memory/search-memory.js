/**
 * Purpose: case-insensitively search timestamped memory records without changing them.
 * Usage: node scripts/memory/search-memory.js <query>
 * Required arguments: one non-empty query.
 * Example: npm run memory:search -- idempotency
 * Expected output: matching file names and line numbers, or "No matches" with exit code 0.
 * Errors: rejects an empty query and reports unreadable files.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { memoryDir, memoryFiles } from "../_context-utils.js";

const query = process.argv.slice(2).join(" ").trim();
if (!query) { console.error("Usage: node scripts/memory/search-memory.js <query>"); process.exit(1); }
const needle = query.toLowerCase();
let matches = 0;
for (const name of await memoryFiles()) {
  const lines = (await fs.readFile(path.join(memoryDir, name), "utf8")).split(/\r?\n/);
  lines.forEach((line, index) => { if (line.toLowerCase().includes(needle)) { console.log(`${name}:${index + 1}: ${line}`); matches++; } });
}
if (!matches) console.log(`No matches for "${query}".`);
