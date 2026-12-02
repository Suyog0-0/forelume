import { runMetar, runForecast } from "../lib/pipeline.js";
import { checkSources } from "../lib/check.js";

// EventBridge inputs:
// {"mode":"metar"} every 30 minutes; {"mode":"forecast"} every three hours;
// {"mode":"metar","hours":168} for an initial backfill; {"mode":"check"} checks sources only.
export async function handler(event = {}) {
  const mode = event.mode || "metar";
  if (mode === "check") return checkSources();
  if (mode !== "metar" && mode !== "forecast") throw new Error(`Unknown mode: ${mode}`);

  const summary = mode === "forecast" ? await runForecast() : await runMetar({ hours: event.hours || 3 });
  console.log(JSON.stringify({ msg: "run finished", mode, ...summary }));
  if (summary.status === "failed") throw new Error("Run failed: every fetch failed");
  return summary;
}
