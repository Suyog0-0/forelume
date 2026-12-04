import { checkSources } from "../lib/check.ts";

const result = await checkSources();
console.log(JSON.stringify(result, null, 2));
const metarOk = result.metar.every((item) => item.ok && typeof item.reports_in_24h === "number" && item.reports_in_24h >= 36 && typeof item.newest_age_minutes === "number" && item.newest_age_minutes < 120);
const modelsOk = result.models.every((item) => item.ok);
console.log(metarOk ? "METAR: PASS" : "METAR: FAIL (need at least 36 of 48 reports and a report under two hours old)");
console.log(modelsOk ? "MODELS: PASS" : "MODELS: FAIL (check active model IDs and available variables)");
process.exitCode = metarOk && modelsOk ? 0 : 1;
