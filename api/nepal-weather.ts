import { stations as configuredStations } from "../config/index.ts";
import type { ApiHandler } from "./http";
import { cached } from "../lib/cache.ts";
import { fetchNepalWeather } from "../lib/sources/nepal-weather.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { getCanonicalStationSnapshot } from "../lib/station-live.ts";

const STATION_ICAO = "VNKT";
const stationConfig = configuredStations.find((station) => station.icao === STATION_ICAO);
if (!stationConfig) throw new Error(`Missing configured weather station ${STATION_ICAO}`);

const stationLocation = { icao: stationConfig.icao, name: stationConfig.name, lat: stationConfig.lat, lon: stationConfig.lon, elev_m: stationConfig.elev_m };

const handler: ApiHandler = async (request, response) => {
  const started = Date.now();
  const includeReport = request.query.include_report !== "0" && request.query.include_report !== "false";
  const forceRefresh = Boolean(request.query.fresh);
  const attemptedAt = new Date().toISOString();

  const forecastPromise = cached(
    `nepal-weather:${stationConfig.lat}:${stationConfig.lon}`,
    async () => {
      const forecast = await fetchNepalWeather(stationConfig.lat, stationConfig.lon);
      return { forecast, retrievedAt: new Date().toISOString() };
    },
    { freshMs: 120_000, staleMs: 900_000, forceRefresh, allowStaleOnError: true },
  );

  const stationCheck = includeReport
    ? getCanonicalStationSnapshot(STATION_ICAO, { forceRefresh })
        .then(({ snapshot, age_minutes, cacheState, recoveredFromRuntime }) => ({
          station: snapshot.station,
          observation: snapshot.observation,
          history: snapshot.history,
          source: snapshot.source,
          age_minutes,
          checkedAt: snapshot.checked_at,
          error: cacheState === "stale" || recoveredFromRuntime ? "Showing most recent valid station reading." : null,
        }))
        .catch((error: unknown) => {
          logApiFailure("station-report-check", error, started, { station: STATION_ICAO });
          return { station: stationLocation, observation: null, history: [], source: "db-archive" as const, age_minutes: null, checkedAt: null, error: "The station archive could not be checked." };
        })
    : Promise.resolve({ station: stationLocation, observation: null, history: [], source: "db-archive" as const, age_minutes: null, checkedAt: null as string | null, error: null as string | null });

  try {
    const [{ value: forecastEntry }, stationResult] = await Promise.all([forecastPromise, stationCheck]);
    response.setHeader("Cache-Control", forceRefresh ? "no-store" : "public, max-age=30, s-maxage=120, stale-while-revalidate=300");
    return response.status(200).json({
      location: { latitude: stationConfig.lat, longitude: stationConfig.lon },
      station: stationLocation,
      source: "Open-Meteo",
      data_type: "model-estimated current conditions and forecasts",
      timezone: forecastEntry.forecast.timezone,
      forecast_retrieved_at: forecastEntry.retrievedAt,
      forecast: forecastEntry.forecast,
      station_report: {
        station: stationResult.station,
        observation: stationResult.observation,
        history: stationResult.history,
        source: stationResult.source,
        age_minutes: stationResult.age_minutes,
        checked_at: stationResult.checkedAt,
        attempted_at: attemptedAt,
        status: !includeReport ? "missing" : stationResult.error ? "unavailable" : stationResult.observation ? "available" : "missing",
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
