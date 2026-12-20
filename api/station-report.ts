import { logApiFailure } from "../lib/diagnostics.ts";
import { getCanonicalStationSnapshot, normalizeLiveMetar } from "../lib/station-live.ts";
import { guardApiRequest, isTruthyQueryFlag } from "../lib/security.ts";
import type { ApiHandler } from "./_http.ts";

export { normalizeLiveMetar };

const STATION_ICAO = "VNKT";

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "station-report", limit: 60, windowMs: 60_000 } })) {
    return response;
  }
  const started = Date.now();
  const forceRefresh = isTruthyQueryFlag(request.query.refresh);
  const attemptedAt = new Date().toISOString();
  try {
    const { snapshot, age_minutes, cacheState, recoveredFromRuntime } = await getCanonicalStationSnapshot(STATION_ICAO, { forceRefresh });
    const degraded = cacheState === "stale" || recoveredFromRuntime;
    response.setHeader("Cache-Control", forceRefresh || degraded ? "no-store" : "public, max-age=15, s-maxage=45, stale-while-revalidate=180");
    return response.status(200).json({
      station: snapshot.station,
      observation: snapshot.observation,
      history: snapshot.history,
      source: snapshot.source,
      age_minutes,
      checked_at: snapshot.checked_at,
      attempted_at: attemptedAt,
      status: !snapshot.observation ? "missing" : degraded ? "unavailable" : "available",
      ...(degraded ? { error: "Latest live check failed; showing the most recent valid station reading." } : {}),
    });
  } catch (error) {
    logApiFailure("station-report-check", error, started, { station: STATION_ICAO });
    response.setHeader("Cache-Control", "no-store");
    return response.status(503).json({ error: "The station report could not be checked. The last displayed report is retained." });
  }
};
export default handler;
