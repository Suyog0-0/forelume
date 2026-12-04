/**
 * Purpose: rebuild the generated timestamped-memory index in .ai/memory/README.md.
 * Usage: node --experimental-strip-types scripts/ai-context/update-context-index.ts
 * Required arguments: none.
 * Example: npm run context:index
 * Expected output: the number of timestamped records indexed.
 * Errors: stops if protected markers are missing; it changes only the marker-delimited index.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { memoryDir, memoryFiles, pathFromRoot } from "../_context-utils.ts";

const readme = pathFromRoot(".ai", "memory", "README.md");
const start = "<!-- MEMORY_INDEX:START -->";
const end = "<!-- MEMORY_INDEX:END -->";
const current = await fs.readFile(readme, "utf8");
const entries: string[] = [];
for (const name of await memoryFiles()) {
  const text = await fs.readFile(path.join(memoryDir, name), "utf8");
  const session = text.match(/^- Session:\s*(.+)$/m)?.[1] || "Unlabeled session";
  const category = text.match(/^- Category:\s*(.+)$/m)?.[1] || "Uncategorized";
  entries.push(`- [${name}](${name}) — ${session} (${category})`);
}
const replacement = `${start}\n${entries.join("\n") || "_No timestamped session records have been indexed yet._"}\n${end}`;
const begin = current.indexOf(start); const finish = current.indexOf(end);
if (begin === -1 || finish === -1 || finish < begin) throw new Error("Memory index markers are missing or invalid.");
await fs.writeFile(readme, `${current.slice(0, begin)}${replacement}${current.slice(finish + end.length)}`, "utf8");
console.log(`Updated memory index with ${entries.length} record(s).`);
