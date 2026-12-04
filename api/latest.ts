import { getLatest } from "../lib/queries.ts";
import type { ApiHandler } from "./http";
const handler: ApiHandler = async (_request, response) => {
  try {
    const data = await getLatest("VNKT");
    if (!data) return response.status(404).json({ error: "Station not found" });
    response.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60");
    return response.status(200).json(data);
  } catch (error) { console.error("Latest observation query failed", error); return response.status(500).json({ error: "Server error" }); }
};
export default handler;
