import { stations as configuredStations } from "../config/index.ts";
import type { ApiHandler } from "./http";
import { fetchNepalWeather } from "../lib/sources/nepal-weather.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { getLatestObservation } from "../lib/queries.ts";

const STATION_ICAO = "VNKT";
const stationConfig = configuredStations.find((station) => station.icao === STATION_ICAO);
if (!stationConfig) throw new Error(`Missing configured weather station ${STATION_ICAO}`);

const stationLocation = { icao: stationConfig.icao, name: stationConfig.name, lat: stationConfig.lat, lon: stationConfig.lon, elev_m: stationConfig.elev_m };

const handler: ApiHandler = async (_request, response) => {
  const started = Date.now();
  const attemptedAt = new Date().toISOString();
  const stationCheck = getLatestObservation(STATION_ICAO).then((report) => ({ report, error: null as string | null, checkedAt: new Date().toISOString() })).catch((error: unknown) => {
    logApiFailure("station-report-check", error, started, { station: STATION_ICAO });
    return { report: null, error: "The station archive could not be checked.", checkedAt: null };
  });
  try {
    const [forecast, stationResult] = await Promise.all([fetchNepalWeather(stationConfig.lat, stationConfig.lon), stationCheck]);
    const checkedAt = stationResult.checkedAt;
    response.setHeader("Cache-Control", "public, max-age=0, s-maxage=120, stale-while-revalidate=300");
    return response.status(200).json({
      location: { latitude: stationConfig.lat, longitude: stationConfig.lon },
      station: stationLocation,
      source: "Open-Meteo",
      data_type: "model-estimated current conditions and forecasts",
      timezone: forecast.timezone,
      forecast_retrieved_at: attemptedAt,
      forecast,
      station_report: {
        station: stationResult.report?.station ?? stationLocation,
        observation: stationResult.report?.observation ?? null,
        age_minutes: stationResult.report?.age_minutes ?? null,
        checked_at: checkedAt,
        attempted_at: attemptedAt,
        status: stationResult.error ? "unavailable" : stationResult.report ? "available" : "missing",
        ...(stationResult.error ? { error: stationResult.error } : {}),
      },
    });
  } catch (error) {
    logApiFailure("nepal-weather", error, started, { station: STATION_ICAO, source: "Open-Meteo" });
    response.setHeader("Cache-Control", "no-store");
    return response.status(502).json({ error: "Forecast data is temporarily unavailable. Please try again." });
  }
};
export default handler;
