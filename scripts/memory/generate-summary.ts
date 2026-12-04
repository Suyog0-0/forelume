/**
 * Purpose: print a compact chronological summary of timestamped memory records.
 * Usage: node --experimental-strip-types scripts/memory/generate-summary.ts
 * Required arguments: none.
 * Example: npm run memory:summary
 * Expected output: each record's metadata and its first summary paragraph.
 * Errors: reports unreadable records; it never writes or changes memory.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { memoryDir, memoryFiles } from "../_context-utils.ts";

const value = (text: string, label: string): string => text.match(new RegExp(`^- ${label}:\\s*(.+)$`, "m"))?.[1] || "Not recorded";
const files = await memoryFiles();
for (const name of files) {
  const text = await fs.readFile(path.join(memoryDir, name), "utf8");
  const summary = text.match(/## Summary\s*\r?\n\s*([^\r\n]+)/)?.[1]?.trim() || "No summary recorded.";
  console.log(`${name}\n  Created: ${value(text, "Created")}\n  Session: ${value(text, "Session")}\n  Category: ${value(text, "Category")}\n  Summary: ${summary}`);
}
if (!files.length) console.log("No timestamped memory records exist.");
