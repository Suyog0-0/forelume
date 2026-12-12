import type { ApiHandler } from "./http";
import { searchNepalPlaces } from "../lib/sources/nepal-weather.ts";
const handler: ApiHandler = async (request, response) => {
  const rawQuery = request.query.q;
  const query = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 80) : "";
  if (query.length < 2) return response.status(200).json({ locations: [] });
  try {
    const locations = await searchNepalPlaces(query);
    response.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600, stale-while-revalidate=21600");
    return response.status(200).json({ locations });
  } catch { return response.status(502).json({ error: "Location search is temporarily unavailable" }); }
};
export default handler;
