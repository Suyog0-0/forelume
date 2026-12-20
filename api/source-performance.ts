import { getSourcePerformance } from "../lib/queries.ts";
import type { ApiHandler } from "./_http.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { guardApiRequest, singleQueryString } from "../lib/security.ts";

const VALID_PERIODS = new Set(["1", "7", "30"]);
const VALID_LEADS = new Set(["6", "12", "24", "48"]);

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "source-performance", limit: 30, windowMs: 60_000 } })) {
    return response;
  }
  const startedAt = Date.now();
  const periodParam = singleQueryString(request.query.period);
  const leadParam = singleQueryString(request.query.lead);
  const periodRaw = periodParam.value === undefined || periodParam.value === "" ? "7" : periodParam.value;
  const leadRaw = leadParam.value === undefined || leadParam.value === "" ? "24" : leadParam.value;
  if (!periodParam.valid || !leadParam.valid || !VALID_PERIODS.has(periodRaw) || !VALID_LEADS.has(leadRaw)) {
    response.setHeader("Cache-Control", "no-store");
    return response.status(400).json({ error: "Invalid period or lead parameter" });
  }
  const period = Number(periodRaw) as 1 | 7 | 30;
  const lead = Number(leadRaw) as 6 | 12 | 24 | 48;

  try {
    const data = await getSourcePerformance(period, lead);
    response.setHeader("Cache-Control", "public, max-age=60, s-maxage=120, stale-while-revalidate=300");
    return response.status(200).json(data);
  } catch (error) {
    logApiFailure("source-performance", error, startedAt, {
      station: "VNKT", period_days: period, lead_hours: lead,
      source: "NOAA AWC METAR and Open-Meteo model snapshots",
      phase: "retrieval-or-processing",
    });
    response.setHeader("Cache-Control", "no-store");
    return response.status(503).json({
      error: "Source performance analysis is temporarily unavailable. Please try again later.",
      operation: "source-performance",
    });
  }
};

export default handler;
