import { fetchMetar } from "./sources/awc.ts";
import { fetchForecast, series } from "./sources/openmeteo.ts";
import { stations, models } from "../config/index.ts";

interface MetarCheck { icao: string; ok: boolean; status?: number; error?: string; reports_in_24h?: number; expected?: number; newest_age_minutes?: number | null }
interface ModelCheck { code: string; ok: boolean; status?: number; error?: string; hours?: number; has_temperature?: boolean; has_dew_point?: boolean; has_wind?: boolean; grid_elevation_m?: number; first_values?: unknown[] | null }

export async function checkSources(): Promise<{ metar: MetarCheck[]; models: ModelCheck[] }> {
  const metar: MetarCheck[] = [];
  const modelResults: ModelCheck[] = [];
  for (const station of stations) {
    const result = await fetchMetar(station.icao, 24);
    if (!result.ok) { metar.push({ icao: station.icao, ok: false, status: result.status, error: result.error }); continue; }
    const times = result.payload.map((item) => typeof item.reportTime === "string" ? new Date(item.reportTime).getTime() : NaN).filter(Number.isFinite);
    metar.push({ icao: station.icao, ok: true, reports_in_24h: times.length, expected: 48, newest_age_minutes: times.length ? Math.round((Date.now() - Math.max(...times)) / 60_000) : null });
  }
  const station = stations[0];
  if (!station) throw new Error("At least one station must be configured");
  for (const model of models) {
    const result = await fetchForecast(model, station);
    if (!result.ok) { modelResults.push({ code: model.code, ok: false, status: result.status, error: result.error }); continue; }
    const hourly = result.payload.hourly ?? {};
    const temp = series(hourly, "temperature_2m", model.code);
    const dew = series(hourly, "dew_point_2m", model.code);
    const wind = series(hourly, "wind_speed_10m", model.code);
    modelResults.push({ code: model.code, ok: Boolean(temp && dew && wind), hours: Array.isArray(hourly.time) ? hourly.time.length : 0, has_temperature: Boolean(temp), has_dew_point: Boolean(dew), has_wind: Boolean(wind), grid_elevation_m: result.payload.elevation, first_values: temp?.slice(0, 3) ?? null });
  }
  return { metar, models: modelResults };
}
