import { getPool } from "../lib/db.ts";
import type { ApiHandler } from "./http";
const handler: ApiHandler = async (_request, response) => {
  try {
    const result = await getPool("reader").query(`SELECT s.icao, s.name, s.lat, s.lon, s.elev_m, (SELECT max(report_time) FROM observation WHERE station_id=s.station_id) AS last_observation, (SELECT max(as_of_utc) FROM forecast WHERE station_id=s.station_id) AS last_forecast, (SELECT min(report_time) FROM observation WHERE station_id=s.station_id) AS first_observation, (SELECT min(valid_utc) FROM forecast WHERE station_id=s.station_id) AS first_forecast_valid, (SELECT max(valid_utc) FROM forecast WHERE station_id=s.station_id) AS last_forecast_valid FROM station s ORDER BY s.name`);
    response.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=3600");
    return response.status(200).json({ stations: result.rows });
  } catch (error) { console.error("Station query failed", error); return response.status(500).json({ error: "Server error" }); }
};
export default handler;
