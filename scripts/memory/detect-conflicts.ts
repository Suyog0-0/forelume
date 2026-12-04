/**
 * Purpose: flag identical technical-decision bullets repeated across timestamped memory records.
 * Usage: node --experimental-strip-types scripts/memory/detect-conflicts.ts
 * Required arguments: none.
 * Example: npm run memory:conflicts
 * Expected output: duplicate decision candidates for human review, or a no-duplicate message.
 * Errors: reports malformed/unreadable records; it never resolves or changes historical memory.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { memoryDir, memoryFiles } from "../_context-utils.ts";

const occurrences = new Map<string, string[]>();
for (const name of await memoryFiles()) {
  const text = await fs.readFile(path.join(memoryDir, name), "utf8");
  const section = text.match(/## Technical Decisions\s*\r?\n([\s\S]*?)(?=\r?\n## |$)/)?.[1] || "";
  for (const line of section.split(/\r?\n/).filter((item) => item.startsWith("- ") && item.length > 2)) {
    const key = line.slice(2).replace(/\s+/g, " ").trim().toLowerCase();
    const names = occurrences.get(key) ?? [];
    names.push(name);
    occurrences.set(key, names);
  }
}
const duplicates = [...occurrences.entries()].filter(([, names]) => names.length > 1);
if (!duplicates.length) console.log("No identical technical-decision bullets were found across timestamped records.");
for (const [decision, names] of duplicates) console.log(`Review duplicate decision in ${names.join(", ")}: ${decision}`);
