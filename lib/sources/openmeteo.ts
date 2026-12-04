import { getJson, USER_AGENT } from "../http.ts";

export interface ForecastModel { code: string; label: string }
export interface ForecastStation { icao: string; lat: number; lon: number }
export interface OpenMeteoHourly { time?: unknown; [key: string]: unknown }
export interface OpenMeteoPayload { hourly?: OpenMeteoHourly; elevation?: number; [key: string]: unknown }
function isObject(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function isOpenMeteoPayload(value: unknown): value is OpenMeteoPayload {
  return isObject(value) && (value.hourly === undefined || isObject(value.hourly)) && (value.elevation === undefined || typeof value.elevation === "number");
}

export async function fetchForecast(model: ForecastModel, station: ForecastStation) {
  const url = "https://api.open-meteo.com/v1/forecast" + `?latitude=${encodeURIComponent(station.lat)}&longitude=${encodeURIComponent(station.lon)}` + "&hourly=temperature_2m,dew_point_2m,wind_speed_10m" + `&models=${encodeURIComponent(model.code)}` + "&wind_speed_unit=kn&forecast_days=4&timezone=GMT";
  const result = await getJson(url, { "User-Agent": USER_AGENT });
  if (!result.ok) return { model: model.code, station_icao: station.icao, ...result };
  if (!isOpenMeteoPayload(result.payload)) return { model: model.code, station_icao: station.icao, ok: false as const, status: result.status, error: "Open-Meteo returned an unexpected forecast payload" };
  return { model: model.code, station_icao: station.icao, ok: true as const, status: result.status, payload: result.payload };
}

export function series(hourly: OpenMeteoHourly, name: string, modelCode: string): unknown[] | null {
  const suffixed = hourly[`${name}_${modelCode}`];
  const plain = hourly[name];
  return Array.isArray(suffixed) ? suffixed : Array.isArray(plain) ? plain : null;
}
