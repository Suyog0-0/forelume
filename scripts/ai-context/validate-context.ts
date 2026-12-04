/**
 * Purpose: verify required portable AI-context files and obvious Git ignore conflicts.
 * Usage: node --experimental-strip-types scripts/ai-context/validate-context.ts
 * Required arguments: none.
 * Example: npm run context:validate
 * Expected output: a pass report, or missing-file/ignore errors with exit code 1.
 * Errors: this checker is read-only and reports invalid structure rather than repairing it.
 */
import fs from "node:fs/promises";
import { pathFromRoot, readText } from "../_context-utils.ts";

const required = ["AI_CONTEXT.md", ".ai/README.md", ".ai/ai-context.md", ".ai/spec.md", ".ai/memory/README.md", ".ai/instructions/development.md", ".ai/templates/memory-template.md", "scripts/README.md"];
const references = ["architecture.md", "steps.md"];
let errors: number = 0;
for (const relative of required) { try { await fs.access(pathFromRoot(relative)); } catch { console.error(`Missing required context file: ${relative}`); errors++; } }
for (const relative of references) { try { await fs.access(pathFromRoot(relative)); } catch { console.error(`Missing referenced authority: ${relative}`); errors++; } }
const ignore = await readText(".gitignore");
for (const line of ignore.split(/\r?\n/).map((item) => item.trim())) {
  if (line === ".ai" || line === ".ai/" || line === "AI_CONTEXT.md") { console.error(`Git ignore conflict: ${line}`); errors++; }
}
if (errors) { console.error(`Context validation failed with ${errors} issue(s).`); process.exitCode = 1; }
else console.log("Context validation passed: required files exist and no direct .ai/ or AI_CONTEXT.md ignore rule was found.");
