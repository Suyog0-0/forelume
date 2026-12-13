import { getLatest } from "../lib/queries.ts";
import type { ApiHandler } from "./http";
import { logApiFailure } from "../lib/diagnostics.ts";
const handler: ApiHandler = async (request, response) => {
  const startedAt = Date.now();
  const queryIcao = request.query.icao;
  const icao = typeof queryIcao === "string" && /^[A-Z0-9]{4}$/i.test(queryIcao) ? queryIcao.toUpperCase() : "VNKT";
  const forceRefresh = Boolean(request.query.refresh);
  try {
    const data = await getLatest(icao, { forceRefresh });
    if (!data) return response.status(404).json({ error: "Station not found" });
    response.setHeader("Cache-Control", forceRefresh ? "no-store" : "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
    return response.status(200).json(data);
  } catch (error) { logApiFailure("latest", error, startedAt, { station: icao }); return response.status(500).json({ error: "Database query failed", operation: "latest" }); }
};
export default handler;
