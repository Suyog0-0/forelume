/**
 * Purpose: print only the AI documentation relevant to a task category, so agents
 *          load a bounded context instead of re-reading the repository.
 * Usage:   node --experimental-strip-types scripts/ai-context/load-context.ts <task> [--list]
 * Example: npm run context:load -- frontend
 * Expected output: the selected task's context documents concatenated with file headers.
 * Errors: unknown or missing task exits 1 with the task list. Read-only.
 */
import { pathFromRoot, readText } from "../_context-utils.ts";

type Task = {
  title: string;
  files: string[]; // repo-relative paths printed in order
  codeHint: string; // where the related source lives
};

const TASKS: Record<string, Task> = {
  frontend: {
    title: "Frontend (React/Vite app, styling, charts)",
    files: [".ai/architecture/frontend.md", ".ai/rules.md"],
    codeHint: "src/App.tsx, src/components/, src/styles/, src/contracts.ts",
  },
  api: {
    title: "API (Vercel serverless handlers)",
    files: [".ai/architecture/backend.md", ".ai/rules.md"],
    codeHint: "api/, lib/http.ts, lib/params.ts, src/contracts.ts",
  },
  database: {
    title: "Database (schema, migrations, pools)",
    files: [".ai/architecture/backend.md", ".ai/decisions.md"],
    codeHint: "db/, lib/db.ts, lib/queries.ts, lib/sql.ts",
  },
  pipeline: {
    title: "Ingestion pipeline (fetch, raw store, idempotent upsert)",
    files: [".ai/architecture/backend.md", ".ai/rules.md", ".ai/decisions.md"],
    codeHint: "lib/pipeline.ts, lib/rawstore.ts, lib/sources/, lambda/, scripts/run-ingest.ts",
  },
  weather: {
    title: "Weather logic (comparison, freshness, units, scoring)",
    files: [".ai/domain/weather.md", ".ai/decisions.md"],
    codeHint: "src/simpleComparison.ts, src/weatherTruth.ts, src/weather.ts, src/time.ts",
  },
  testing: {
    title: "Testing and validation",
    files: [".ai/rules.md", ".ai/troubleshooting.md"],
    codeHint: "test/ (node --test), npm run typecheck / test / build / security:check",
  },
  deployment: {
    title: "Deployment (Vercel, GitHub Actions, Lambda)",
    files: [".ai/architecture/backend.md", ".ai/troubleshooting.md"],
    codeHint: "vercel.json, .github/workflows/, lambda/, .env.example",
  },
  full: {
    title: "Full context (all architecture + rules)",
    files: [
      ".ai/architecture/frontend.md",
      ".ai/architecture/backend.md",
      ".ai/domain/weather.md",
      ".ai/rules.md",
      ".ai/decisions.md",
      ".ai/troubleshooting.md",
    ],
    codeHint: "whole repository",
  },
};

const args = process.argv.slice(2);

if (args.includes("--list")) {
  console.log("Available tasks:\n");
  for (const [name, task] of Object.entries(TASKS)) console.log(`  ${name.padEnd(10)} ${task.title}`);
  process.exit(0);
}

const name = args[0];
const task = name ? TASKS[name] : undefined;
if (!task) {
  console.error(`Unknown or missing task${name ? ` "${name}"` : ""}.`);
  console.error("Run with --list to see available tasks, e.g.: npm run context:load -- --list");
  process.exit(1);
}

const header = `# Context: ${task.title}\n\nRelated source: ${task.codeHint}\n`;
const sections: string[] = [];
for (const file of task.files) {
  try {
    const text = await readText(file);
    sections.push(`\n<!-- ===== ${file} ===== -->\n\n${text.trim()}`);
  } catch {
    console.error(`Warning: missing context file: ${file}`);
  }
}

console.log(`${header}${sections.join("\n")}`);
