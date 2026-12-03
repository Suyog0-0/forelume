import { spawn } from "node:child_process";

const children = [
  spawn(process.execPath, ["--env-file=.env", "scripts/dev-api.js"], {
    stdio: "inherit",
    env: process.env,
  }),
  spawn(process.execPath, ["node_modules/vite/bin/vite.js", ...process.argv.slice(2)], {
    stdio: "inherit",
    env: process.env,
  }),
];

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill(signal);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

for (const child of children) {
  child.on("exit", (code, signal) => {
    if (!shuttingDown && code !== 0) {
      console.error(`Development service stopped (${code ?? signal}).`);
      shutdown("SIGTERM");
      process.exitCode = code || 1;
    }
  });
}
