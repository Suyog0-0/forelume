// Usage: npm run ingest -- metar 168 | metar | forecast
import { runMetar, runForecast } from "../lib/pipeline.js";

const mode = process.argv[2] || "metar";
const hours = Number(process.argv[3] || 3);
if (mode !== "metar" && mode !== "forecast") {
  console.error("Usage: npm run ingest -- [metar [hours]|forecast]");
  process.exit(1);
}

const summary = mode === "forecast" ? await runForecast() : await runMetar({ hours });
console.log(summary);
process.exit(summary.status === "failed" ? 1 : 0);
