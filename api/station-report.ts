import { stations as configuredStations } from "../config/index.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { getLatestObservation } from "../lib/queries.ts";
import type { ApiHandler } from "./http";

const STATION_ICAO = "VNKT";
const stationConfig = configuredStations.find((station) => station.icao === STATION_ICAO);
if (!stationConfig) throw new Error(`Missing configured weather station ${STATION_ICAO}`);
const stationLocation = { icao: stationConfig.icao, name: stationConfig.name, lat: stationConfig.lat, lon: stationConfig.lon, elev_m: stationConfig.elev_m };

const handler: ApiHandler = async (_request, response) => {
  const started = Date.now();
  try {
    const report = await getLatestObservation(STATION_ICAO);
    const checkedAt = new Date().toISOString();
    response.setHeader("Cache-Control", "no-store");
    return response.status(200).json({
      station: report?.station ?? stationLocation,
      observation: report?.observation ?? null,
      age_minutes: report?.age_minutes ?? null,
      checked_at: checkedAt,
      attempted_at: checkedAt,
      status: report ? "available" : "missing",
    });
  } catch (error) {
    logApiFailure("station-report-check", error, started, { station: STATION_ICAO });
    response.setHeader("Cache-Control", "no-store");
    return response.status(503).json({ error: "The station report could not be checked. The last displayed report is retained." });
  }
};
export default handler;
