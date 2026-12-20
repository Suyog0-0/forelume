import { getLatest } from "../lib/queries.ts";
import type { ApiHandler } from "./_http.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { guardApiRequest, isTruthyQueryFlag, singleQueryString } from "../lib/security.ts";

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "latest", limit: 60, windowMs: 60_000 } })) {
    return response;
  }
  const startedAt = Date.now();
  const icaoParam = singleQueryString(request.query.icao);
  if (!icaoParam.valid) {
    response.setHeader("Cache-Control", "no-store");
    return response.status(400).json({ error: "Invalid station code" });
  }
  let icao = "VNKT";
  if (icaoParam.value !== undefined && icaoParam.value.trim() !== "") {
    const candidate = icaoParam.value.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(candidate)) {
      response.setHeader("Cache-Control", "no-store");
      return response.status(400).json({ error: "Invalid station code" });
    }
    icao = candidate;
  }
  const forceRefresh = isTruthyQueryFlag(request.query.refresh);
  try {
    const data = await getLatest(icao, { forceRefresh });
    if (!data) {
      response.setHeader("Cache-Control", "no-store");
      return response.status(404).json({ error: "Station not found" });
    }
    response.setHeader("Cache-Control", forceRefresh ? "no-store" : "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
    return response.status(200).json(data);
  } catch (error) {
    logApiFailure("latest", error, startedAt, { station: icao });
    response.setHeader("Cache-Control", "no-store");
    return response.status(500).json({ error: "Database query failed", operation: "latest" });
  }
};
export default handler;
