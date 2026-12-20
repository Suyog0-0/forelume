import type { ApiHandler } from "./_http.ts";
import { cached } from "../lib/cache.ts";
import { searchNepalPlaces } from "../lib/sources/nepal-weather.ts";
import { guardApiRequest, singleQueryString } from "../lib/security.ts";
import { logApiFailure } from "../lib/diagnostics.ts";

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "nepal-locations", limit: 20, windowMs: 60_000 } })) {
    return response;
  }
  const rawQuery = singleQueryString(request.query.q);
  if (!rawQuery.valid || (rawQuery.value !== undefined && rawQuery.value.length > 100)) {
    response.setHeader("Cache-Control", "no-store");
    return response.status(400).json({ error: "Invalid location search query" });
  }
  const cleaned = (rawQuery.value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
  if (cleaned.length < 2) {
    response.setHeader("Cache-Control", "public, max-age=300");
    return response.status(200).json({ locations: [] });
  }
  const startedAt = Date.now();
  try {
    const { value: locations } = await cached(
      `nepal-locations:${cleaned.toLocaleLowerCase()}`,
      () => searchNepalPlaces(cleaned),
      { freshMs: 3_600_000, staleMs: 21_600_000, allowStaleOnError: true },
    );
    response.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600, stale-while-revalidate=21600");
    return response.status(200).json({ locations });
  } catch (error) {
    logApiFailure("nepal-locations", error, startedAt);
    response.setHeader("Cache-Control", "no-store");
    return response.status(502).json({ error: "Location search is temporarily unavailable" });
  }
};
export default handler;
