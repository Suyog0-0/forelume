import { getJson, USER_AGENT } from "../http.ts";

export interface ForecastModel { code: string; label: string; metadata_code?: string }
export interface ForecastStation { icao: string; lat: number; lon: number }
export interface OpenMeteoHourly { time?: unknown; [key: string]: unknown }
export interface OpenMeteoPayload { hourly?: OpenMeteoHourly; elevation?: number; [key: string]: unknown }
export interface OpenMeteoModelMetadata { model_run_utc: string | null; model_available_utc: string | null; update_interval_seconds: number | null }
function isObject(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function isOpenMeteoPayload(value: unknown): value is OpenMeteoPayload {
  return isObject(value) && (value.hourly === undefined || isObject(value.hourly)) && (value.elevation === undefined || typeof value.elevation === "number");
}

const fromUnixSeconds = (value: unknown): string | null => typeof value === "number" && Number.isFinite(value) && value > 0 ? new Date(value * 1000).toISOString() : null;

/** Open-Meteo publishes run and availability timestamps separately from forecast valid times. */
export async function fetchModelMetadata(model: ForecastModel): Promise<OpenMeteoModelMetadata | null> {
  if (!model.metadata_code) return null;
  const url = `https://api.open-meteo.com/data/${encodeURIComponent(model.metadata_code)}/static/meta.json`;
  const result = await getJson(url, { "User-Agent": USER_AGENT }, { timeoutMs: 5_000, maxAttempts: 1 });
  if (!result.ok) {
    console.warn(JSON.stringify({ operation: "openmeteo-model-metadata", phase: "fetch", model: model.code, status: result.status }));
    return null;
  }
  if (!isObject(result.payload)) {
    console.warn(JSON.stringify({ operation: "openmeteo-model-metadata", phase: "parse", model: model.code, status: result.status }));
    return null;
  }
  const payload = result.payload;
  return {
    model_run_utc: fromUnixSeconds(payload.last_run_initialisation_time),
    model_available_utc: fromUnixSeconds(payload.last_run_availability_time),
    update_interval_seconds: typeof payload.update_interval_seconds === "number" && Number.isFinite(payload.update_interval_seconds) && payload.update_interval_seconds > 0 ? payload.update_interval_seconds : null,
  };
}

export async function fetchForecast(model: ForecastModel, station: ForecastStation, metadata: OpenMeteoModelMetadata | null = null) {
  const url = "https://api.open-meteo.com/v1/forecast" + `?latitude=${encodeURIComponent(station.lat)}&longitude=${encodeURIComponent(station.lon)}` + "&hourly=temperature_2m,dew_point_2m,wind_speed_10m" + `&models=${encodeURIComponent(model.code)}` + "&wind_speed_unit=kn&forecast_days=4&timezone=GMT";
  const result = await getJson(url, { "User-Agent": USER_AGENT });
  if (!result.ok) return { model: model.code, station_icao: station.icao, ...result };
  if (!isOpenMeteoPayload(result.payload)) return { model: model.code, station_icao: station.icao, ok: false as const, status: result.status, error: "Open-Meteo returned an unexpected forecast payload" };
  return {
    model: model.code, station_icao: station.icao, ok: true as const, status: result.status, payload: result.payload,
    model_run_utc: metadata?.model_run_utc ?? null,
    model_available_utc: metadata?.model_available_utc ?? null,
    update_interval_seconds: metadata?.update_interval_seconds ?? null,
  };
}

export function series(hourly: OpenMeteoHourly, name: string, modelCode: string): unknown[] | null {
  const suffixed = hourly[`${name}_${modelCode}`];
  const plain = hourly[name];
  return Array.isArray(suffixed) ? suffixed : Array.isArray(plain) ? plain : null;
}
