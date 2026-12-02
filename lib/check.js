import { fetchMetar } from "./sources/awc.js";
import { fetchForecast, series } from "./sources/openmeteo.js";
import { stations, models } from "../config/index.js";

// Tests upstream providers only; it intentionally does not connect to a database.
export async function checkSources() {
  const out = { metar: [], models: [] };

  for (const station of stations) {
    const result = await fetchMetar(station.icao, 24);
    if (!result.ok) {
      out.metar.push({ icao: station.icao, ok: false, status: result.status, error: result.error });
      continue;
    }
    const times = result.payload.map((item) => new Date(item.reportTime).getTime()).filter((time) => !Number.isNaN(time));
    out.metar.push({
      icao: station.icao,
      ok: true,
      reports_in_24h: times.length,
      expected: 48,
      newest_age_minutes: times.length ? Math.round((Date.now() - Math.max(...times)) / 60_000) : null,
    });
  }

  for (const model of models) {
    const result = await fetchForecast(model, stations[0]);
    if (!result.ok) {
      out.models.push({ code: model.code, ok: false, status: result.status, error: result.error });
      continue;
    }
    const hourly = result.payload.hourly || {};
    const temp = series(hourly, "temperature_2m", model.code);
    const dew = series(hourly, "dew_point_2m", model.code);
    const wind = series(hourly, "wind_speed_10m", model.code);
    out.models.push({
      code: model.code,
      ok: Boolean(temp && dew && wind),
      hours: hourly.time?.length || 0,
      has_temperature: Boolean(temp),
      has_dew_point: Boolean(dew),
      has_wind: Boolean(wind),
      grid_elevation_m: result.payload.elevation,
      first_values: temp?.slice(0, 3) || null,
    });
  }
  return out;
}
