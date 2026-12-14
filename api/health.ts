import { getHealth } from "../lib/queries.ts";
import { probeWeatherSources } from "../lib/health.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { guardApiRequest } from "../lib/security.ts";
import type { ApiHandler } from "./http.ts";

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "health", limit: 60, windowMs: 60_000 } })) {
    return response;
  }
  const startedAt = Date.now();
  try {
    const [database, sources] = await Promise.all([getHealth(), probeWeatherSources()]);
    const databaseAvailable = database.database.status === "connected";
    const sourcesAvailable = Object.values(sources).every((source) => source.status === "available");
    const status = !databaseAvailable ? "unavailable" : !sourcesAvailable ? "degraded" : database.status;
    response.setHeader("Cache-Control", "no-store");
    return response.status(status === "unavailable" || status === "degraded" ? 503 : 200).json({ ...database, api: { status: "available", latency_ms: Date.now() - startedAt }, external_sources: sources, status });
  } catch (error) {
    logApiFailure("health", error, startedAt);
    response.setHeader("Cache-Control", "no-store");
    return response.status(503).json({ api: { status: "available", latency_ms: Date.now() - startedAt }, database: { status: "unavailable" }, status: "unavailable" });
  }
};
export default handler;
