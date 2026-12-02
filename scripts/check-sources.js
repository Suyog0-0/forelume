import { checkSources } from "../lib/check.js";

const result = await checkSources();
console.log(JSON.stringify(result, null, 2));

const metarOk = result.metar.every((item) => item.ok && item.reports_in_24h >= 36 && item.newest_age_minutes !== null && item.newest_age_minutes < 120);
const modelsOk = result.models.every((item) => item.ok);
console.log(metarOk ? "METAR: PASS" : "METAR: FAIL (need at least 36 of 48 reports and a report under two hours old)");
console.log(modelsOk ? "MODELS: PASS" : "MODELS: FAIL (fix retired model IDs or variable names in config/index.js)");
process.exit(metarOk && modelsOk ? 0 : 1);
