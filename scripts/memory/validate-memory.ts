/**
 * Purpose: validate timestamped FORELUME memory records without modifying them.
 * Usage: node --experimental-strip-types scripts/memory/validate-memory.ts
 * Required arguments: none.
 * Example: npm run memory:validate
 * Expected output: a count of valid records, or precise validation errors and exit code 1.
 * Errors: reports unreadable files, invalid UTC filenames, required metadata, or missing sections.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { memoryDir, memoryFiles, memoryPattern } from "../_context-utils.ts";

const sections = ["## Summary", "## Work Completed", "## Technical Decisions", "## Issues Encountered", "## Pending Tasks", "## Important Context for the Next Session"];
const required = ["- Created: ", " UTC", "- Project: FORELUME", "- Session: ", "- Category: ", "- Related Files: "];
let errors = 0;
const files = await memoryFiles();
for (const name of files) {
  const match = name.match(memoryPattern);
  if (!match) { console.error(`${name}: filename is not a valid timestamped memory record.`); errors++; continue; }
  const timestamp = match[1];
  const date = new Date(`${timestamp.slice(0, 10)}T${timestamp.slice(11).replaceAll("-", ":")}Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "-") !== timestamp) {
    console.error(`${name}: filename is not a real UTC timestamp.`); errors++; continue;
  }
  const text = await fs.readFile(path.join(memoryDir, name), "utf8");
  for (const item of [...required, ...sections]) {
    if (!text.includes(item)) { console.error(`${name}: missing ${item}`); errors++; }
  }
  const session = text.match(/^- Session:\s*(.*)$/m)?.[1]?.trim() || "";
  const category = text.match(/^- Category:\s*(.*)$/m)?.[1]?.trim() || "";
  const summary = text.match(/## Summary\s*\r?\n([\s\S]*?)(?=\r?\n## |$)/)?.[1]?.trim() || "";
  const unfinished = /^(?:\.{2,}|tbd|todo|n\/a|placeholder)$/i;
  if (!session || unfinished.test(session)) { console.error(`${name}: session must be a meaningful description.`); errors++; }
  if (!category || unfinished.test(category)) { console.error(`${name}: category must be a meaningful label.`); errors++; }
  if (!summary || /^(?:complete this record|todo:)/i.test(summary)) { console.error(`${name}: add a substantive summary before handoff.`); errors++; }
  for (const heading of sections.slice(1)) {
    const body = text.split(heading)[1]?.split("\n## ")[0]?.trim() || "";
    if (!body || body === "-") { console.error(`${name}: ${heading} is still empty.`); errors++; }
  }
}
if (errors) { console.error(`Memory validation failed with ${errors} issue(s).`); process.exitCode = 1; }
else console.log(`Memory validation passed: ${files.length} timestamped record(s).`);
