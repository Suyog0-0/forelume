import { runMetar, runForecast } from "../lib/pipeline.ts";
import { closePool } from "../lib/db.ts";

const rawMode = process.argv[2]?.trim();
const mode = rawMode || "metar";
const hours = Number(process.argv[3] || 3);
if (mode !== "metar" && mode !== "forecast") throw new Error("Usage: npm run ingest -- [metar [hours]|forecast]");
if (mode === "metar" && (!Number.isInteger(hours) || hours < 1 || hours > 168)) throw new Error("METAR hours must be an integer from 1 to 168");
try {
  const summary = mode === "forecast" ? await runForecast() : await runMetar({ hours });
  console.log(summary);
  if (summary.status === "failed") process.exitCode = 1;
} finally {
  await closePool("writer");
}
