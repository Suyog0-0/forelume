import { runMetar, runForecast } from "../lib/pipeline.ts";
import { checkSources } from "../lib/check.ts";

export interface IngestEvent { mode?: "metar" | "forecast" | "check"; hours?: number }
export async function handler(event: IngestEvent = {}) {
  const mode = event.mode ?? "metar";
  if (mode === "check") return checkSources();
  if (mode !== "metar" && mode !== "forecast") throw new Error(`Unknown mode: ${String(mode)}`);
  const hours = event.hours ?? 3;
  if (mode === "metar" && (!Number.isInteger(hours) || hours < 1 || hours > 168)) throw new Error("hours must be an integer from 1 to 168");
  const summary = mode === "forecast" ? await runForecast() : await runMetar({ hours });
  console.log(JSON.stringify({ msg: "run finished", mode, ...summary }));
  if (summary.status === "failed") throw new Error("Run failed: every fetch failed");
  return summary;
}
