import { getJson, USER_AGENT } from "../http.js";

function base() {
  return process.env.AWC_BASE || "https://aviationweather.gov/api/data";
}

// Last `hours` hours of METAR reports for one airport.
export async function fetchMetar(icao, hours) {
  const url = `${base()}/metar?ids=${encodeURIComponent(icao)}&format=json&hours=${encodeURIComponent(hours)}`;
  const result = await getJson(url, { "User-Agent": USER_AGENT });
  return { station_icao: icao, ...result };
}
