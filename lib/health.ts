import { cached } from "./cache.ts";

export interface SourceProbe { status: "available" | "unavailable"; http_status?: number; latency_ms: number; error?: string }

async function probe(url: string): Promise<SourceProbe> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_500);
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
