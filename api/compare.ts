import { getCompare, getWeatherAnalysis } from "../lib/queries.ts";
import { clampInt, pick } from "../lib/params.ts";
import type { ApiHandler } from "./http";
import { logApiFailure } from "../lib/diagnostics.ts";
const handler: ApiHandler = async (request, response) => {
  const startedAt = Date.now();
  try {
    if (request.query.mode || request.query.icaos) {
      const mode = pick(request.query.mode, ["history", "forecast", "locations"] as const, "history");
      const variable = pick(request.query.variable, ["temp", "dew", "wind"] as const, "temp");
      const icaos = String(request.query.icaos ?? "VNKT").split(",").map((code) => code.trim().toUpperCase()).filter(Boolean).slice(0, 5);
      const from = typeof request.query.from === "string" ? request.query.from : "";
      const to = typeof request.query.to === "string" ? request.query.to : "";
      const lead = clampInt(request.query.lead, 1, 72, 6);
      const data = await getWeatherAnalysis({ mode, variable, icaos, from, to, lead });
      response.setHeader("Cache-Control", "public, max-age=30, s-maxage=120, stale-while-revalidate=600");
      return response.status(200).json(data);
    }
    const variable = pick(request.query.variable, ["temp", "dew", "wind"] as const, "temp");
    const lead = clampInt(request.query.lead, 1, 72, 6);
    const hours = clampInt(request.query.hours, 6, 168, 48);
    const data = await getCompare("VNKT", variable, lead, hours);
    if (!data) return response.status(404).json({ error: "Station not found" });
    response.setHeader("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
    return response.status(200).json(data);
  } catch (error) { logApiFailure("comparison", error, startedAt, { stations: request.query.icaos ?? "VNKT", from: request.query.from ?? null, to: request.query.to ?? null, variable: request.query.variable ?? "temp", source: "PostgreSQL observations and forecast archive" }); return response.status(500).json({ error: "Comparison data retrieval failed", operation: "comparison" }); }
};
export default handler;
