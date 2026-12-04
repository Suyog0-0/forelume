/**
 * Purpose: create a new, non-overwriting UTC development-memory template.
 * Usage: node --experimental-strip-types scripts/memory/create-memory.ts --session "description" --category "maintenance" [--related "a.md, b.ts"]
 * Required arguments: --session and --category.
 * Example: npm run memory:create -- --session "Context system" --category "documentation"
 * Expected output: the relative path of one newly created timestamped Markdown file.
 * Errors: rejects missing arguments, invalid line breaks, or a timestamp collision; never overwrites a record.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { memoryDir, pathFromRoot, requireOption, singleLine, utcTimestamp } from "../_context-utils.ts";

try {
  const args = process.argv.slice(2);
  const session = singleLine(requireOption(args, "--session"));
  const category = singleLine(requireOption(args, "--category"));
  const related = singleLine(args.includes("--related") ? requireOption(args, "--related") : "None recorded");
  const placeholder = /^(?:\.{2,}|tbd|todo|n\/a|placeholder)$/i;
  if (!session || !category || placeholder.test(session) || placeholder.test(category)) {
    throw new Error("Session and category must be meaningful descriptions, not placeholders such as '...'.");
  }
  const timestamp = utcTimestamp();
  const output = path.join(memoryDir, `memory-${timestamp.file}.md`);
  const template = await fs.readFile(pathFromRoot(".ai", "templates", "memory-template.md"), "utf8");
  const content = template.replace("{{CREATED_UTC}}", timestamp.display).replace("{{SESSION}}", session)
    .replace("{{CATEGORY}}", category).replace("{{RELATED_FILES}}", related)
    .replace("{{SUMMARY}}", "TODO: add a concise summary of verified work before handoff.");
  await fs.writeFile(output, content, { encoding: "utf8", flag: "wx" });
  console.log(`Created ${path.relative(pathFromRoot(), output)} (${timestamp.display}). Review and complete it before handoff.`);
} catch (error: unknown) {
  console.error(`Unable to create memory: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
