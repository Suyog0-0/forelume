// Rebuilds rows from a raw-store prefix. Usage: node --env-file=.env scripts/replay.js 2026/12/01[/06]
import { listRaw, loadRaw } from "../lib/rawstore.js";
import { processWrapper } from "../lib/pipeline.js";

const prefix = process.argv[2];
if (!prefix) {
  console.error("Usage: node --env-file=.env scripts/replay.js <yyyy/mm/dd[/hh]>");
  process.exit(1);
}

let files = 0;
const totals = { inserted: 0, updated: 0, unchanged: 0 };
for (const kind of ["metar", "forecast"]) {
  for (const key of await listRaw(`raw/${kind}/${prefix}`)) {
    const text = await loadRaw(key);
    if (!text) {
      console.error("skipped", key, "raw payload was not found");
      continue;
    }
    try {
      const summary = await processWrapper(JSON.parse(text), `${process.env.RAW_STORE || "none"}:${key}`);
      files++;
      totals.inserted += summary.inserted;
      totals.updated += summary.updated;
      totals.unchanged += summary.unchanged;
    } catch (error) {
      console.error("skipped", key, error.message);
    }
  }
}
console.log({ files, ...totals });
