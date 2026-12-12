import { getJson, USER_AGENT, type JsonRequestOptions } from "../http.ts";

export interface MetarReport {
  [key: string]: unknown;
  reportTime?: unknown; rawOb?: unknown; icaoId?: unknown; visib?: unknown;
  temp?: unknown; dewp?: unknown; wdir?: unknown; wspd?: unknown; altim?: unknown;
  wxString?: unknown; fltCat?: unknown; receiptTime?: unknown;
}
function isMetarList(value: unknown): value is MetarReport[] {
  return Array.isArray(value) && value.every((item) => item !== null && typeof item === "object" && !Array.isArray(item));
}
function base(): string { return process.env.AWC_BASE || "https://aviationweather.gov/api/data"; }

export async function fetchMetar(icao: string, hours: number, options: JsonRequestOptions = {}) {
  const url = `${base()}/metar?ids=${encodeURIComponent(icao)}&format=json&hours=${encodeURIComponent(hours)}`;
  const result = await getJson(url, { "User-Agent": USER_AGENT }, options);
  if (!result.ok) return { station_icao: icao, ...result };
  if (!isMetarList(result.payload)) return { station_icao: icao, ok: false as const, status: result.status, error: "AWC returned an unexpected METAR payload" };
  return { station_icao: icao, ok: true as const, status: result.status, payload: result.payload };
}
