import { spawn, type ChildProcess } from "node:child_process";

const children: ChildProcess[] = [
  spawn(process.execPath, ["--experimental-strip-types", "--env-file-if-exists=.env", "--env-file-if-exists=.env.neon", "scripts/dev-api.ts"], { stdio: "inherit", env: process.env }),
  spawn(process.execPath, ["node_modules/vite/bin/vite.js", ...process.argv.slice(2)], { stdio: "inherit", env: process.env }),
];
let shuttingDown = false;
function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill(signal);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
for (const child of children) child.on("exit", (code, signal) => {
  if (!shuttingDown && code !== 0) {
    console.error(`Development service stopped (${code ?? signal}).`);
    shutdown("SIGTERM");
    process.exitCode = code ?? 1;
  }
});
