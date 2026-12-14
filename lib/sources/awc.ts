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
function base(): string {
  const candidate = (process.env.AWC_BASE || "https://aviationweather.gov/api/data").trim().replace(/\/+$/, "");
  const parsed = new URL(candidate);
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || (host !== "aviationweather.gov" && !host.endsWith(".aviationweather.gov"))) {
    throw new Error("Invalid AWC_BASE configuration: must be an HTTPS aviationweather.gov URL");
  }
  return parsed.toString().replace(/\/+$/, "");
}

export async function fetchMetar(icao: string, hours: number, options: JsonRequestOptions = {}) {
  const cleanIcao = icao.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(cleanIcao)) {
    return { station_icao: icao, ok: false as const, status: 400, error: "Invalid ICAO code" };
  }
  const safeHours = Math.min(168, Math.max(1, Math.round(hours)));
  const url = `${base()}/metar?ids=${encodeURIComponent(cleanIcao)}&format=json&hours=${encodeURIComponent(safeHours)}`;
  const result = await getJson(url, { "User-Agent": USER_AGENT }, options);
  if (!result.ok) return { station_icao: icao, ...result };
  if (!isMetarList(result.payload)) return { station_icao: icao, ok: false as const, status: result.status, error: "AWC returned an unexpected METAR payload" };
  return { station_icao: icao, ok: true as const, status: result.status, payload: result.payload };
}
