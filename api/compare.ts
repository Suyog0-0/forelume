import { getCompare } from "../lib/queries.ts";
import { clampInt, pick } from "../lib/params.ts";
import type { ApiHandler } from "./http";
const handler: ApiHandler = async (request, response) => {
  try {
    const variable = pick(request.query.variable, ["temp", "dew", "wind"] as const, "temp");
    const lead = clampInt(request.query.lead, 1, 72, 6);
    const hours = clampInt(request.query.hours, 6, 168, 48);
    const data = await getCompare("VNKT", variable, lead, hours);
    if (!data) return response.status(404).json({ error: "Station not found" });
    response.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    return response.status(200).json(data);
  } catch (error) { console.error("Comparison query failed", error); return response.status(500).json({ error: "Server error" }); }
};
export default handler;
