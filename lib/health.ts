import { cached } from "./cache.ts";

export interface SourceProbe { status: "available" | "unavailable"; http_status?: number; latency_ms: number; error?: string }

async function probe(url: string): Promise<SourceProbe> {
  const started = Date.now();
  const controller = new AbortController();
  // AWC has been measured at ~2 s from Vercel iad1; 3.5 s left too little headroom and flagged healthy sources as down.
  const timer = setTimeout(() => controller.abort(), 6_000);
  try {
    const response = await fetch(url, {
      redirect: "error",
      signal: controller.signal,
      headers: { "User-Agent": "Forelume/1.0 health-check" },
    });
    return { status: response.ok ? "available" : "unavailable", http_status: response.status, latency_ms: Date.now() - started };
  } catch (error) {
    return { status: "unavailable", latency_ms: Date.now() - started, error: error instanceof Error ? error.name : "NetworkError" };
  } finally { clearTimeout(timer); }
}

export async function probeWeatherSources() {
  const { value } = await cached("health:external-sources", async () => {
    const [awc, openMeteo] = await Promise.all([
      probe("https://aviationweather.gov/api/data/metar?ids=VNKT&format=json&hours=1"),
      probe("https://api.open-meteo.com/v1/forecast?latitude=27.697&longitude=85.359&hourly=temperature_2m&forecast_days=1&timezone=GMT"),
    ]);
    return { aviation_weather_center: awc, open_meteo: openMeteo };
  }, { freshMs: 15_000, staleMs: 30_000, allowStaleOnError: true });
  return value;
}

type Status = "fresh" | "stale" | "degraded" | "unavailable";

/**
 * Overall health and HTTP code. Only a failed database means the API cannot serve data (503).
 * Stale data outranks an upstream source outage, since stored data is what the site shows;
 * a source outage on fresh data is "degraded" but still 200, so it is not mistaken for an API outage.
 */
export function healthOutcome(database: Status, sources: Record<string, SourceProbe>): { status: Status; httpStatus: 200 | 503 } {
  if (database === "unavailable") return { status: "unavailable", httpStatus: 503 };
  if (database !== "fresh") return { status: "stale", httpStatus: 200 };
  const sourcesAvailable = Object.values(sources).every((source) => source.status === "available");
  return { status: sourcesAvailable ? "fresh" : "degraded", httpStatus: 200 };
}
