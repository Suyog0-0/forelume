import { getHealth } from "../lib/queries.ts";
import { healthOutcome, probeWeatherSources } from "../lib/health.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { guardApiRequest } from "../lib/security.ts";
import type { ApiHandler } from "./_http.ts";

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "health", limit: 60, windowMs: 60_000 } })) {
    return response;
  }
  const startedAt = Date.now();
  try {
    const [database, sources] = await Promise.all([getHealth(), probeWeatherSources()]);
    const { status, httpStatus } = healthOutcome(database.database.status === "connected" ? database.status : "unavailable", sources);
    response.setHeader("Cache-Control", "no-store");
    return response.status(httpStatus).json({ ...database, api: { status: "available", latency_ms: Date.now() - startedAt }, external_sources: sources, status });
  } catch (error) {
    logApiFailure("health", error, startedAt);
    response.setHeader("Cache-Control", "no-store");
    return response.status(503).json({ api: { status: "available", latency_ms: Date.now() - startedAt }, database: { status: "unavailable" }, status: "unavailable" });
  }
};
export default handler;
