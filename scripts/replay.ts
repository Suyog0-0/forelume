import { listRaw, loadRaw } from "../lib/rawstore.ts";
import { processWrapper } from "../lib/pipeline.ts";

const prefix = process.argv[2];
if (!prefix) throw new Error("Usage: npm run replay -- <yyyy/mm/dd[/hh]>");
let files = 0;
const totals = { inserted: 0, updated: 0, unchanged: 0 };
for (const kind of ["metar", "forecast"] as const) {
  for (const key of await listRaw(`raw/${kind}/${prefix}`)) {
    const text = await loadRaw(key);
    if (!text) { console.error("skipped", key, "raw payload was not found"); continue; }
    try {
      const wrapper: unknown = JSON.parse(text);
      const summary = await processWrapper(wrapper, `${process.env.RAW_STORE || "none"}:${key}`);
      files += 1; totals.inserted += summary.inserted; totals.updated += summary.updated; totals.unchanged += summary.unchanged;
    } catch (error: unknown) { console.error("skipped", key, error instanceof Error ? error.message : "invalid raw data"); }
  }
}
console.log({ files, ...totals });
