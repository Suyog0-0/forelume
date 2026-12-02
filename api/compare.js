import { getCompare } from "../lib/queries.js";
import { clampInt, pick } from "../lib/params.js";

export default async function handler(request, response) {
  try {
    const variable = pick(request.query.variable, ["temp", "dew", "wind"], "temp");
    const lead = clampInt(request.query.lead, 1, 72, 6);
    const hours = clampInt(request.query.hours, 6, 168, 48);
    const data = await getCompare("VNKT", variable, lead, hours);
    if (!data) return response.status(404).json({ error: "Station not found" });
    response.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    return response.status(200).json(data);
  } catch (error) {
    console.error(error);
    return response.status(500).json({ error: "Server error" });
  }
}
