import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const failures: string[] = [];

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

// 1. Check .gitignore protects env files and secrets
const gitignore = fs.readFileSync(".gitignore", "utf8");
for (const required of [".env", ".env.*"]) {
  if (!gitignore.split(/\r?\n/).some((line) => line.trim() === required)) {
    failures.push(`.gitignore is missing required rule: ${required}`);
  }
}

// 2. Static SAST checks on src/ and api/ and lib/
const sourceFiles = [...walk("src"), ...walk("api"), ...walk("lib"), ...walk("public")]
  .filter((file) => /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file));

const secretPatterns: Array<{ pattern: RegExp; label: string }> = [
  // Tests use the made-up Neon host ep-demo and the reserved .test domain.
  { pattern: /postgres(?:ql)?:\/\/[^:\s/]+:[^@\s]+@(?!localhost\b|127\.0\.0\.1\b|ep-demo\b|[\w.-]+\.test\b)/i, label: "non-local PostgreSQL connection string with a password" },
  { pattern: /\bnpg_[A-Za-z0-9]{8,}/, label: "Neon database password" },
  { pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, label: "embedded private key" },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/, label: "AWS access key ID" },
  { pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/, label: "GitHub access token" },
];

const forbiddenPatterns: Array<{ pattern: RegExp; label: string; scope?: RegExp }> = [
  { pattern: /\bdangerouslySetInnerHTML\b/, label: "dangerouslySetInnerHTML usage" },
  { pattern: /\binnerHTML\s*=/, label: "direct innerHTML assignment" },
  { pattern: /\beval\s*\(/, label: "eval() invocation" },
  { pattern: /\bnew\s+Function\s*\(/, label: "new Function() invocation" },
  { pattern: /\bimport\.meta\.env\.VITE_.*(?:SECRET|TOKEN|PASSWORD|DATABASE|KEY)/i, label: "sensitive VITE_ client env usage" },
  { pattern: /child_process/, label: "child_process import in runtime app code", scope: /^(src|api|lib)\// },
];

for (const file of sourceFiles) {
  const text = fs.readFileSync(file, "utf8");
  for (const rule of forbiddenPatterns) {
    if (rule.scope && !rule.scope.test(file)) continue;
    if (rule.pattern.test(text)) {
      failures.push(`${file}: detected ${rule.label}`);
    }
  }
}

// Secrets can land in any tracked file: docs, scripts, workflows, SQL and tests included.
const trackedFiles = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter((file) => file && fs.existsSync(file));
for (const file of trackedFiles) {
  const text = fs.readFileSync(file, "utf8");
  for (const rule of secretPatterns) {
    if (rule.pattern.test(text)) failures.push(`${file}: detected ${rule.label}`);
  }
}

// 3. Check built production bundle (if present) for leaked secrets or source maps
if (fs.existsSync("dist")) {
  for (const file of walk("dist")) {
    if (file.endsWith(".map")) failures.push(`${file}: production source map should not be emitted`);
    if (/\.(js|css|html)$/.test(file)) {
      const content = fs.readFileSync(file, "utf8");
      if (/neon\.tech|DATABASE_URL|UPSTASH_REDIS|postgres(?:ql)?:\/\//i.test(content)) {
        failures.push(`${file}: potential server configuration or DB string leaked into dist/`);
      }
    }
  }
}

// 4. Verify GitHub Actions workflows pin third-party actions to 40-char commit SHAs and avoid direct shell interpolation
for (const wf of walk(".github/workflows").filter((file) => /\.ya?ml$/.test(file))) {
  const text = fs.readFileSync(wf, "utf8");
  const lines = text.split(/\r?\n/);
  let inRunBlock = false;
  let runIndent = 0;
  lines.forEach((line, index) => {
    const usesMatch = /^\s*-?\s*uses:\s*([^\s#]+)/.exec(line);
    if (usesMatch) {
      const ref = usesMatch[1];
      // This repository's own workflows are called by path and always run from the same commit.
      if (!ref.startsWith("./.github/workflows/") && !/@[0-9a-f]{40}$/i.test(ref)) {
        failures.push(`${wf}:${index + 1}: GitHub Action '${ref}' must be pinned to a full 40-character commit SHA`);
      }
    }
    const indent = line.search(/\S/);
    if (inRunBlock) {
      if (indent !== -1 && indent <= runIndent) {
        inRunBlock = false;
      } else if (/\$\{\{\s*github\.event\./.test(line)) {
        failures.push(`${wf}:${index + 1}: avoid direct \${{ github.event.* }} interpolation inside run scripts; pass via env`);
      }
    }
    const runMatch = /^(\s*)(?:-\s*)?run:\s*(.*)$/.exec(line);
    if (runMatch) {
      if (runMatch[2].trim().startsWith("|") || runMatch[2].trim().startsWith(">")) {
        inRunBlock = true;
        runIndent = runMatch[1].length;
      } else if (/\$\{\{\s*github\.event\./.test(runMatch[2])) {
        failures.push(`${wf}:${index + 1}: avoid direct \${{ github.event.* }} interpolation inside run commands; pass via env`);
      }
    }
  });
}

if (failures.length > 0) {
  console.error("Security hygiene checks failed:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Security hygiene checks passed (${sourceFiles.length} source files, ${trackedFiles.length} tracked files scanned for secrets).`);
}
