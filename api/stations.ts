import { cached } from "../lib/cache.ts";
import { getPool } from "../lib/db.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { guardApiRequest } from "../lib/security.ts";
import type { ApiHandler } from "./_http.ts";

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "stations", limit: 60, windowMs: 60_000 } })) {
    return response;
  }
  const startedAt = Date.now();
  try {
    const { value: rows } = await cached("stations:list", async () => {
      const result = await getPool("reader").query(`SELECT s.icao, s.name, s.lat, s.lon, s.elev_m, (SELECT max(report_time) FROM observation WHERE station_id=s.station_id) AS last_observation, (SELECT max(as_of_utc) FROM forecast WHERE station_id=s.station_id) AS last_forecast, (SELECT min(report_time) FROM observation WHERE station_id=s.station_id) AS first_observation, (SELECT min(valid_utc) FROM forecast WHERE station_id=s.station_id) AS first_forecast_valid, (SELECT max(valid_utc) FROM forecast WHERE station_id=s.station_id) AS last_forecast_valid FROM station s ORDER BY s.name`);
      return result.rows;
    }, { freshMs: 120_000, staleMs: 600_000, allowStaleOnError: true });
    response.setHeader("Cache-Control", "public, max-age=60, s-maxage=600, stale-while-revalidate=3600");
    return response.status(200).json({ stations: rows });
  } catch (error) {
    logApiFailure("stations", error, startedAt);
    response.setHeader("Cache-Control", "no-store");
    return response.status(500).json({ error: "Server error" });
  }
};
export default handler;
