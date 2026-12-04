/**
 * Purpose: check that required FORELUME architectural decisions have durable documentation.
 * Usage: node --experimental-strip-types scripts/ai-context/check-decisions.ts
 * Required arguments: none.
 * Example: npm run context:decisions
 * Expected output: one confirmation per documented decision, or missing-topic errors and exit code 1.
 * Errors: this checker is read-only; it prompts a contributor to document missing decisions rather than inventing them.
 */
import { readText } from "../_context-utils.ts";

const sources = await Promise.all([readText("architecture.md"), readText("docs/decisions.md"), readText(".ai/ai-context.md")]);
const corpus = sources.join("\n").toLowerCase();
const decisions: Array<[string, string[]]> = [
  ["raw-first ingestion", ["raw-first", "raw payload"]],
  ["point-in-time forecast semantics", ["as-of", "as_of_utc"]],
  ["persistence baseline", ["persistence baseline", "no-change"]],
  ["read/write separation", ["read-only", "writer"]],
  ["UTC storage", ["utc", "asia/kathmandu"]],
];
let missing = 0;
for (const [name, terms] of decisions) {
  if (terms.some((term) => corpus.includes(term))) console.log(`Documented: ${name}`);
  else { console.error(`Missing documented decision: ${name}`); missing++; }
}
if (missing) process.exitCode = 1;
