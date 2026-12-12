import { getJson, USER_AGENT } from "../http.ts";

const GEOCODING = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST = "https://api.open-meteo.com/v1/forecast";
const NEPAL_BOUNDS = { south: 26, north: 31, west: 79, east: 89 };
const PROVINCE_LABELS: Record<string, string> = {
  "province no. 1": "Koshi Province", "province no. 2": "Madhesh Province",
  "province no. 3": "Bagmati Province", "province no. 4": "Gandaki Province",
  "province no. 5": "Lumbini Province", "province no. 6": "Karnali Province",
  "province no. 7": "Sudurpashchim Province", "koshi pradesh": "Koshi Province",
  "madhesh pradesh": "Madhesh Province", "bagmati pradesh": "Bagmati Province",
  "gandaki pradesh": "Gandaki Province", "lumbini pradesh": "Lumbini Province",
  "karnali pradesh": "Karnali Province", "sudurpashchim pradesh": "Sudurpashchim Province",
};
const placeKey = (value: string | null) => (value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase();

export interface NepalPlace {
  id: number;
  name: string;
  province: string | null;
  district: string | null;
  latitude: number;
  longitude: number;
  elevation_m: number | null;
  timezone: string;
  country: "Nepal";
}

export interface WeatherPayload {
  latitude: number; longitude: number; elevation?: number; timezone: string;
  current?: Record<string, unknown>; current_units?: Record<string, string>;
  hourly?: Record<string, unknown>; hourly_units?: Record<string, string>;
  daily?: Record<string, unknown>; daily_units?: Record<string, string>;
}

function isRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function finiteNumber(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }

export async function searchNepalPlaces(query: string): Promise<NepalPlace[]> {
  const url = new URL(GEOCODING);
  url.search = new URLSearchParams({ name: query, count: "20", countryCode: "NP", language: "en", format: "json" }).toString();
  const response = await getJson(url.toString(), { "User-Agent": USER_AGENT }, { timeoutMs: 5_000, maxAttempts: 1 });
  if (!response.ok) throw new Error("Location search is temporarily unavailable");
  const results = isRecord(response.payload) && Array.isArray(response.payload.results) ? response.payload.results : [];
  const places = results.flatMap((candidate): Array<NepalPlace & { population: number }> => {
    if (!isRecord(candidate) || candidate.country_code !== "NP" || !finiteNumber(candidate.id) || typeof candidate.name !== "string" || !finiteNumber(candidate.latitude) || !finiteNumber(candidate.longitude)) return [];
    if (candidate.latitude < NEPAL_BOUNDS.south || candidate.latitude > NEPAL_BOUNDS.north || candidate.longitude < NEPAL_BOUNDS.west || candidate.longitude > NEPAL_BOUNDS.east) return [];
    const admin1 = typeof candidate.admin1 === "string" ? candidate.admin1 || null : null;
    const province = admin1 ? PROVINCE_LABELS[admin1.toLocaleLowerCase()] ?? admin1 : null;
    return [{ id: candidate.id, name: candidate.name, province, district: typeof candidate.admin2 === "string" ? candidate.admin2 || null : null, latitude: candidate.latitude, longitude: candidate.longitude, elevation_m: finiteNumber(candidate.elevation) ? candidate.elevation : null, timezone: typeof candidate.timezone === "string" ? candidate.timezone : "Asia/Kathmandu", country: "Nepal", population: finiteNumber(candidate.population) ? candidate.population : 0 }];
  });
  const exactName = query.toLocaleLowerCase();
  const ranked = places.sort((a, b) => Number(b.name.toLocaleLowerCase() === exactName) - Number(a.name.toLocaleLowerCase() === exactName) || b.population - a.population);
  const seen = new Set<string>();
  const deduplicated = ranked.filter((place) => {
    const key = [place.name, place.district, place.province].map(placeKey).join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return deduplicated.slice(0, 20).map(({ population: _population, ...place }) => place);
}

export async function fetchNepalWeather(latitude: number, longitude: number): Promise<WeatherPayload> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < NEPAL_BOUNDS.south || latitude > NEPAL_BOUNDS.north || longitude < NEPAL_BOUNDS.west || longitude > NEPAL_BOUNDS.east) throw new Error("Choose a location within Nepal");
  const params = new URLSearchParams({
    latitude: String(latitude), longitude: String(longitude), timezone: "Asia/Kathmandu", timeformat: "iso8601",
    temperature_unit: "celsius", wind_speed_unit: "kmh", precipitation_unit: "mm", forecast_days: "7",
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility",
    hourly: "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,rain,weather_code,wind_speed_10m,wind_direction_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_direction_10m_dominant",
  });
  const response = await getJson(`${FORECAST}?${params}`, { "User-Agent": USER_AGENT }, { timeoutMs: 8_000, maxAttempts: 1 });
  if (!response.ok) throw new Error("Weather forecasts are temporarily unavailable");
  const payload = response.payload;
  if (!isRecord(payload) || !finiteNumber(payload.latitude) || !finiteNumber(payload.longitude) || typeof payload.timezone !== "string" || !isRecord(payload.current) || !isRecord(payload.hourly) || !isRecord(payload.daily)) throw new Error("Weather provider returned incomplete data");
  return payload as unknown as WeatherPayload;
}

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const radians = (value: number) => value * Math.PI / 180;
  const dLat = radians(lat2 - lat1), dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
