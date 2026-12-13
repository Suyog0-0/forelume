import { getSourcePerformance } from "../lib/queries.ts";
import { pick } from "../lib/params.ts";
import type { ApiHandler } from "./http";
import { logApiFailure } from "../lib/diagnostics.ts";

const handler: ApiHandler = async (request, response) => {
  const startedAt = Date.now();
  const period = Number(pick(request.query.period, ["1", "7", "30"] as const, "7")) as 1 | 7 | 30;
  const lead = Number(pick(request.query.lead, ["6", "12", "24", "48"] as const, "24")) as 6 | 12 | 24 | 48;
  try {
    const data = await getSourcePerformance(period, lead);
    response.setHeader("Cache-Control", "public, max-age=60, s-maxage=120, stale-while-revalidate=300");
    return response.status(200).json(data);
  } catch (error) {
    const value = error as { code?: unknown; message?: unknown };
    const message = typeof value?.message === "string" ? value.message : "";
    const migrationRequired = value?.code === "42703" && /model_run_utc|model_available_utc|update_interval_seconds/.test(message);
    logApiFailure("source-performance", error, startedAt, {
      station: "VNKT", period_days: period, lead_hours: lead,
      source: "NOAA AWC METAR and Open-Meteo model snapshots",
      phase: "retrieval-or-processing",
    });
    return response.status(503).json({
      error: migrationRequired
        ? "Database migration 003 is required for source timing. Apply it and wait for a new forecast ingestion; older snapshots cannot be backfilled with model run times."
        : "Source performance analysis is unavailable. Confirm database connectivity and try again.",
      operation: "source-performance",
      migration_required: migrationRequired,
    });
  }
};

export default handler;
